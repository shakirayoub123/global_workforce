import {
  and,
  asc,
  attendanceDays,
  attendanceEvents,
  companies,
  eq,
  gte,
  holidays,
  inArray,
  isNull,
  leaveRequests,
  leaveTypes,
  lte,
  memberships,
  regularizationRequests,
  shifts,
  sql,
  withTenant,
  workerProfiles,
  type Tx,
} from '@workforce/db';
import type {
  AttendanceDay,
  AttendanceDaysQuery,
  AttendanceDaysResponse,
} from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import type { Tenant } from '../../lib/tenant.ts';
import {
  addDays,
  computeDay,
  datesBetween,
  localDate,
  type DayEvent,
  type DayLeave,
  type DayOverride,
  type DayShift,
} from './days.ts';

export async function companyTimezone(tx: Tx, companyId: string): Promise<string> {
  const [company] = await tx
    .select({ timezone: companies.timezone })
    .from(companies)
    .where(eq(companies.id, companyId));
  return company?.timezone ?? 'UTC';
}

export type WorkerCalendar = {
  membershipId: string;
  userId: string;
  /** Local date the worker joined; no days before it. */
  joinedOn: string;
  shift: DayShift | null;
};

/** Active workers with the shift that applies to each (their own, else the default). */
export async function workerCalendars(
  tx: Tx,
  timezone: string,
  userIds?: string[],
): Promise<WorkerCalendar[]> {
  const shiftRows = await tx
    .select({
      id: shifts.id,
      name: shifts.name,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      graceMinutes: shifts.graceMinutes,
      halfDayMinutes: shifts.halfDayMinutes,
      weeklyOff: shifts.weeklyOff,
      isDefault: shifts.isDefault,
    })
    .from(shifts)
    .where(isNull(shifts.deletedAt));
  const byId = new Map(shiftRows.map((s) => [s.id, s]));
  const fallback = shiftRows.find((s) => s.isDefault) ?? null;

  const conditions = [
    eq(memberships.role, 'worker'),
    eq(memberships.status, 'active'),
    isNull(memberships.deletedAt),
  ];
  if (userIds?.length === 0) return [];
  if (userIds) conditions.push(inArray(memberships.userId, userIds));
  const rows = await tx
    .select({
      membershipId: memberships.id,
      userId: memberships.userId,
      createdAt: memberships.createdAt,
      shiftId: workerProfiles.shiftId,
    })
    .from(memberships)
    .leftJoin(workerProfiles, eq(workerProfiles.membershipId, memberships.id))
    .where(and(...conditions));
  return rows.map((r) => ({
    membershipId: r.membershipId,
    userId: r.userId,
    joinedOn: localDate(r.createdAt, timezone),
    shift: (r.shiftId ? byId.get(r.shiftId) : undefined) ?? fallback,
  }));
}

export async function holidayDates(tx: Tx, from: string, to: string): Promise<Set<string>> {
  const rows = await tx
    .select({ date: holidays.date })
    .from(holidays)
    .where(and(isNull(holidays.deletedAt), gte(holidays.date, from), lte(holidays.date, to)));
  return new Set(rows.map((r) => r.date));
}

/**
 * Recomputes and stores `attendance_days` for local dates `from`..`to` (inclusive, all
 * before today), for the given users or every active worker. Idempotent: upserts.
 */
export async function recomputeDays(
  tx: Tx,
  companyId: string,
  range: { from: string; to: string },
  userIds?: string[],
): Promise<number> {
  const timezone = await companyTimezone(tx, companyId);
  const now = new Date();
  const yesterday = addDays(localDate(now, timezone), -1);
  const to = range.to < yesterday ? range.to : yesterday;
  if (range.from > to) return 0;

  // One recompute per company at a time (held until the transaction ends). Without it the
  // hourly roll-up could read inputs, an approval commit, and the roll-up then overwrite
  // the approved day with its stale result. Reads below run after the lock, so they see
  // everything committed before it was granted.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'days:' + companyId}::text))`);

  const workers = await workerCalendars(tx, timezone, userIds);
  if (workers.length === 0) return 0;
  const offDays = await holidayDates(tx, range.from, to);

  const local = sql<string>`to_char(${attendanceEvents.capturedAt} at time zone ${timezone}, 'YYYY-MM-DD')`;
  const eventRows = await tx
    .select({
      userId: attendanceEvents.userId,
      type: attendanceEvents.type,
      capturedAt: attendanceEvents.capturedAt,
      day: local,
    })
    .from(attendanceEvents)
    .where(
      and(
        inArray(
          attendanceEvents.userId,
          workers.map((w) => w.userId),
        ),
        sql`(${attendanceEvents.capturedAt} at time zone ${timezone})::date between ${range.from}::date and ${to}::date`,
      ),
    )
    .orderBy(asc(attendanceEvents.capturedAt));
  const events = new Map<string, DayEvent[]>();
  for (const e of eventRows) {
    const key = `${e.userId}|${e.day}`;
    const list = events.get(key) ?? [];
    list.push({ type: e.type, capturedAt: e.capturedAt });
    events.set(key, list);
  }

  // Approved fixes; the latest decision wins when a day was fixed more than once.
  const fixRows = await tx
    .select({
      userId: regularizationRequests.userId,
      date: regularizationRequests.date,
      checkInAt: regularizationRequests.checkInAt,
      checkOutAt: regularizationRequests.checkOutAt,
    })
    .from(regularizationRequests)
    .where(
      and(
        eq(regularizationRequests.status, 'approved'),
        isNull(regularizationRequests.deletedAt),
        gte(regularizationRequests.date, range.from),
        lte(regularizationRequests.date, to),
        inArray(
          regularizationRequests.userId,
          workers.map((w) => w.userId),
        ),
      ),
    )
    .orderBy(asc(regularizationRequests.decidedAt));
  const fixes = new Map<string, DayOverride>();
  for (const f of fixRows) {
    fixes.set(`${f.userId}|${f.date}`, { checkIn: f.checkInAt, checkOut: f.checkOutAt });
  }

  // Approved leave overlapping the range, spread over its dates.
  const leaveRows = await tx
    .select({
      userId: leaveRequests.userId,
      leaveTypeId: leaveRequests.leaveTypeId,
      fromDate: leaveRequests.fromDate,
      toDate: leaveRequests.toDate,
      halfDay: leaveRequests.halfDay,
    })
    .from(leaveRequests)
    .where(
      and(
        eq(leaveRequests.status, 'approved'),
        isNull(leaveRequests.deletedAt),
        lte(leaveRequests.fromDate, to),
        gte(leaveRequests.toDate, range.from),
        inArray(
          leaveRequests.userId,
          workers.map((w) => w.userId),
        ),
      ),
    );
  const leaves = new Map<string, DayLeave>();
  for (const l of leaveRows) {
    for (const date of datesBetween(l.fromDate, l.toDate)) {
      leaves.set(`${l.userId}|${date}`, { leaveTypeId: l.leaveTypeId, halfDay: l.halfDay });
    }
  }

  const rows = [];
  for (const w of workers) {
    const start = w.joinedOn > range.from ? w.joinedOn : range.from;
    for (const date of datesBetween(start, to)) {
      const day = computeDay({
        date,
        timezone,
        shift: w.shift,
        isHoliday: offDays.has(date),
        events: events.get(`${w.userId}|${date}`) ?? [],
        now,
        override: fixes.get(`${w.userId}|${date}`) ?? null,
        leave: leaves.get(`${w.userId}|${date}`) ?? null,
      });
      rows.push({
        companyId,
        userId: w.userId,
        date,
        shiftId: w.shift?.id ?? null,
        ...day,
        computedAt: now,
      });
    }
  }
  // Postgres caps bind parameters; write in chunks.
  for (let i = 0; i < rows.length; i += 500) {
    await tx
      .insert(attendanceDays)
      .values(rows.slice(i, i + 500))
      .onConflictDoUpdate({
        target: [attendanceDays.companyId, attendanceDays.userId, attendanceDays.date],
        set: {
          dayType: sql`excluded.day_type`,
          status: sql`excluded.status`,
          shiftId: sql`excluded.shift_id`,
          firstIn: sql`excluded.first_in`,
          lastOut: sql`excluded.last_out`,
          workedMinutes: sql`excluded.worked_minutes`,
          lateMinutes: sql`excluded.late_minutes`,
          overtimeMinutes: sql`excluded.overtime_minutes`,
          missingCheckOut: sql`excluded.missing_check_out`,
          regularized: sql`excluded.regularized`,
          leaveTypeId: sql`excluded.leave_type_id`,
          leaveHalfDay: sql`excluded.leave_half_day`,
          computedAt: sql`excluded.computed_at`,
          updatedAt: sql`now()`,
        },
      });
  }
  return rows.length;
}

/** Recomputes one past local day for one user, e.g. after an offline event synced late. */
export async function recomputeDayFor(
  tenant: Tenant,
  userId: string,
  instant: Date,
): Promise<void> {
  await withTenant(db, tenant.companyId, async (tx) => {
    const timezone = await companyTimezone(tx, tenant.companyId);
    const date = localDate(instant, timezone);
    await recomputeDays(tx, tenant.companyId, { from: date, to: date }, [userId]);
  });
}

/**
 * Attendance days in a range (plan §6.3 `GET /attendance/days`). Days not computed yet
 * are computed now, so the answer never depends on the nightly job having run. Workers
 * see only their own; admins and managers anyone's (`workerId`) or everyone's.
 */
export async function getAttendanceDays(
  tenant: Tenant,
  userId: string,
  query: AttendanceDaysQuery,
): Promise<AttendanceDaysResponse> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const timezone = await companyTimezone(tx, tenant.companyId);
    const yesterday = addDays(localDate(new Date(), timezone), -1);
    const to = query.to < yesterday ? query.to : yesterday;

    let userIds: string[] | undefined;
    if (tenant.role === 'worker') {
      userIds = [userId];
    } else if (query.workerId) {
      const [member] = await tx
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(
          and(
            eq(memberships.id, query.workerId),
            eq(memberships.role, 'worker'),
            isNull(memberships.deletedAt),
          ),
        );
      if (!member) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Worker not found');
      userIds = [member.userId];
    }
    if (query.from > to) return { timezone, to, items: [] };

    // Fill gaps (days never computed), without touching days already stored.
    const workers = await workerCalendars(tx, timezone, userIds);
    const stored = await tx
      .select({ userId: attendanceDays.userId, date: attendanceDays.date })
      .from(attendanceDays)
      .where(
        and(
          gte(attendanceDays.date, query.from),
          lte(attendanceDays.date, to),
          ...(userIds ? [inArray(attendanceDays.userId, userIds)] : []),
        ),
      );
    const have = new Set(stored.map((s) => `${s.userId}|${s.date}`));
    const missing = workers
      .filter((w) =>
        datesBetween(w.joinedOn > query.from ? w.joinedOn : query.from, to).some(
          (d) => !have.has(`${w.userId}|${d}`),
        ),
      )
      .map((w) => w.userId);
    if (missing.length) {
      await recomputeDays(tx, tenant.companyId, { from: query.from, to }, missing);
    }

    const rows = await tx
      .select({
        workerId: memberships.id,
        userId: attendanceDays.userId,
        date: attendanceDays.date,
        dayType: attendanceDays.dayType,
        status: attendanceDays.status,
        shiftName: shifts.name,
        firstIn: attendanceDays.firstIn,
        lastOut: attendanceDays.lastOut,
        workedMinutes: attendanceDays.workedMinutes,
        lateMinutes: attendanceDays.lateMinutes,
        overtimeMinutes: attendanceDays.overtimeMinutes,
        missingCheckOut: attendanceDays.missingCheckOut,
        regularized: attendanceDays.regularized,
        leaveTypeId: attendanceDays.leaveTypeId,
        leaveTypeName: leaveTypes.name,
        leaveHalfDay: attendanceDays.leaveHalfDay,
        computedAt: attendanceDays.computedAt,
      })
      .from(attendanceDays)
      .innerJoin(
        memberships,
        and(
          eq(memberships.userId, attendanceDays.userId),
          eq(memberships.role, 'worker'),
          isNull(memberships.deletedAt),
        ),
      )
      .leftJoin(shifts, eq(shifts.id, attendanceDays.shiftId))
      .leftJoin(leaveTypes, eq(leaveTypes.id, attendanceDays.leaveTypeId))
      .where(
        and(
          gte(attendanceDays.date, query.from),
          lte(attendanceDays.date, to),
          ...(userIds ? [inArray(attendanceDays.userId, userIds)] : []),
        ),
      )
      .orderBy(asc(attendanceDays.date), asc(memberships.id));

    const items: AttendanceDay[] = rows.map((r) => ({
      ...r,
      firstIn: r.firstIn?.toISOString() ?? null,
      lastOut: r.lastOut?.toISOString() ?? null,
      computedAt: r.computedAt.toISOString(),
    }));
    return { timezone, to, items };
  });
}

/**
 * The nightly roll-up (plan §6.3), as system work across companies. For each company it
 * recomputes the last 3 local days, so events synced up to 48 h late are counted.
 * Idempotent: safe to run every hour and from several processes.
 */
export async function runDailyAttendance(): Promise<{ companies: number; days: number }> {
  // System work: lists every company outside any tenant (plain `db`), then works per tenant.
  const all = await db
    .select({ id: companies.id, timezone: companies.timezone })
    .from(companies)
    .where(isNull(companies.deletedAt));
  let days = 0;
  for (const c of all) {
    const yesterday = addDays(localDate(new Date(), c.timezone), -1);
    days += await withTenant(db, c.id, (tx) =>
      recomputeDays(tx, c.id, { from: addDays(yesterday, -2), to: yesterday }),
    );
  }
  return { companies: all.length, days };
}
