import { minutesOfDay, type DayStatus, type DayType } from '@workforce/validators';

/**
 * Pure rules for one worker's day (plan §6.3: late, half day, absent, overtime).
 * No database here, so the rules are tested on their own; `days-service.ts` feeds them.
 */

export type DayShift = {
  id: string;
  name: string;
  /** "HH:MM" or "HH:MM:SS" local time. */
  startTime: string;
  endTime: string;
  graceMinutes: number;
  halfDayMinutes: number;
  weeklyOff: number[];
};

export type DayEvent = { type: 'check_in' | 'check_out'; capturedAt: Date };

export type ComputedDay = {
  dayType: DayType;
  status: DayStatus;
  firstIn: Date | null;
  lastOut: Date | null;
  workedMinutes: number;
  lateMinutes: number;
  overtimeMinutes: number;
  missingCheckOut: boolean;
  regularized: boolean;
  leaveTypeId: string | null;
  leaveHalfDay: boolean;
};

/** Approved leave covering the day (S4.4). */
export type DayLeave = { leaveTypeId: string; halfDay: boolean };

const DAY_MS = 86_400_000;

/** YYYY-MM-DD of an instant in a time zone. */
export const localDate = (instant: Date, timezone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(instant);

/** Minutes after local midnight of an instant in a time zone. */
export function localMinutes(instant: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get('hour') * 60 + get('minute');
}

/** The UTC instant of a local date and "HH:MM" time in a time zone. */
export function zonedInstant(date: string, time: string, timezone: string): Date {
  const wall = Date.parse(`${date}T${time.slice(0, 5)}:00Z`);
  // The zone's offset at that moment: format the guess back and compare.
  const offsetAt = (ms: number) => {
    const p = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const v = (t: string) => p.find((x) => x.type === t)!.value;
    const asUtc = Date.parse(
      `${v('year')}-${v('month')}-${v('day')}T${v('hour')}:${v('minute')}:${v('second')}Z`,
    );
    return asUtc - ms;
  };
  const first = wall - offsetAt(wall);
  return new Date(wall - offsetAt(first));
}

/** ISO weekday (1 = Monday … 7 = Sunday) of a YYYY-MM-DD date. */
export const isoWeekday = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
};

/** Every YYYY-MM-DD from `from` to `to`, inclusive. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY_MS) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

export function dayTypeOf(date: string, shift: DayShift | null, isHoliday: boolean): DayType {
  if (isHoliday) return 'holiday';
  if (shift?.weeklyOff.includes(isoWeekday(date))) return 'weekly_off';
  return 'working';
}

/**
 * One day's result.
 * - No check-in: `absent` on a working day, else `weekly_off` / `holiday`.
 * - Working day: `half_day` if worked < the half-day mark, else `late` if the first check-in
 *   came after start + grace, else `present`. Overtime is work beyond the shift's length.
 * - Off day or holiday with work: `present`, all of it overtime.
 * - A check-in never closed: on a past day it counts up to the shift's end (nothing if it
 *   came after the end) and `missingCheckOut` is set; while the day runs it counts to `now`.
 */
export function computeDay(input: {
  date: string;
  timezone: string;
  shift: DayShift | null;
  isHoliday: boolean;
  /** That day's events, oldest first. */
  events: DayEvent[];
  /** Instant to count an open check-in up to while the day is still running. */
  now: Date;
  /** An approved regularisation's times (S4.3). */
  override?: DayOverride | null;
  /** Approved leave on this date (S4.4). */
  leave?: DayLeave | null;
}): ComputedDay {
  const events = input.override ? overriddenEvents(input.events, input.override) : input.events;
  const judged = judgeDay({ ...input, events });
  const regularized = !!input.override;
  // Leave matters only on working days; it is not charged on weekly offs or holidays either.
  if (!input.leave || judged.dayType !== 'working') {
    return { ...judged, regularized, leaveTypeId: null, leaveHalfDay: false };
  }
  const leaveTypeId = input.leave.leaveTypeId;
  if (!input.leave.halfDay) {
    // On leave all day: no lateness or overtime is judged, even if they checked in.
    return {
      ...judged,
      status: 'leave',
      lateMinutes: 0,
      overtimeMinutes: 0,
      regularized,
      leaveTypeId,
      leaveHalfDay: false,
    };
  }
  // Half a day off: only the other half is expected, and which half is not recorded,
  // so lateness is not judged. No work at all: the other half is missing (absent).
  const status: DayStatus = !judged.firstIn
    ? 'absent'
    : input.shift && judged.workedMinutes < input.shift.halfDayMinutes
      ? 'half_day'
      : 'present';
  return {
    ...judged,
    status,
    lateMinutes: 0,
    regularized,
    leaveTypeId,
    leaveHalfDay: true,
  };
}

export type DayOverride = { checkIn: Date | null; checkOut: Date | null };

/**
 * An approved fix replaces the day with one span: its check-in (else the first recorded
 * one) to its check-out (else the last recorded one, if the day ended checked out).
 * Breaks between several recorded pairs are not kept on a fixed day.
 */
export function overriddenEvents(events: DayEvent[], fix: DayOverride): DayEvent[] {
  const checkIn = fix.checkIn ?? events.find((e) => e.type === 'check_in')?.capturedAt ?? null;
  if (!checkIn) return [];
  const recordedOut =
    events.at(-1)?.type === 'check_out' ? (events.at(-1)?.capturedAt ?? null) : null;
  const checkOut = fix.checkOut ?? recordedOut;
  const out: DayEvent[] = [{ type: 'check_in', capturedAt: checkIn }];
  if (checkOut && checkOut > checkIn) out.push({ type: 'check_out', capturedAt: checkOut });
  return out;
}

function judgeDay(input: {
  date: string;
  timezone: string;
  shift: DayShift | null;
  isHoliday: boolean;
  events: DayEvent[];
  now: Date;
}): Omit<ComputedDay, 'regularized' | 'leaveTypeId' | 'leaveHalfDay'> {
  const { date, timezone, shift, events } = input;
  const dayType = dayTypeOf(date, shift, input.isHoliday);
  const firstIn = events.find((e) => e.type === 'check_in')?.capturedAt ?? null;
  if (!firstIn) {
    return {
      dayType,
      status: dayType === 'working' ? 'absent' : dayType,
      firstIn: null,
      lastOut: null,
      workedMinutes: 0,
      lateMinutes: 0,
      overtimeMinutes: 0,
      missingCheckOut: false,
    };
  }

  const lastOut = events.findLast((e) => e.type === 'check_out')?.capturedAt ?? null;
  const missingCheckOut = events.at(-1)?.type === 'check_in';
  const dayOver = localDate(input.now, timezone) > date;
  const shiftEnd = shift ? zonedInstant(date, shift.endTime, timezone).getTime() : null;

  let workedMs = 0;
  let openedAt: number | null = null;
  for (const e of events) {
    const at = e.capturedAt.getTime();
    if (e.type === 'check_in') openedAt ??= at;
    else if (openedAt !== null) {
      workedMs += at - openedAt;
      openedAt = null;
    }
  }
  if (openedAt !== null) {
    const until = dayOver ? (shiftEnd ?? openedAt) : input.now.getTime();
    workedMs += Math.max(0, until - openedAt);
  }
  const workedMinutes = Math.floor(workedMs / 60_000);

  if (dayType !== 'working' || !shift) {
    return {
      dayType,
      status: 'present',
      firstIn,
      lastOut,
      workedMinutes,
      lateMinutes: 0,
      overtimeMinutes: dayType === 'working' ? 0 : workedMinutes,
      missingCheckOut,
    };
  }

  const lateMinutes = Math.max(0, localMinutes(firstIn, timezone) - minutesOfDay(shift.startTime));
  const shiftLength = minutesOfDay(shift.endTime) - minutesOfDay(shift.startTime);
  const status: DayStatus =
    workedMinutes < shift.halfDayMinutes
      ? 'half_day'
      : lateMinutes > shift.graceMinutes
        ? 'late'
        : 'present';
  return {
    dayType,
    status,
    firstIn,
    lastOut,
    workedMinutes,
    lateMinutes,
    overtimeMinutes: Math.max(0, workedMinutes - shiftLength),
    missingCheckOut,
  };
}
