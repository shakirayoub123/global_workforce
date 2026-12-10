import {
  attendanceDays,
  attendanceEvents,
  companies,
  eq,
  holidays,
  inArray,
  memberships,
  newId,
  projectMembers,
  projects,
  projectSites,
  leaveTypes,
  shifts,
  users,
  workerProfiles,
} from '@workforce/db';
import {
  attendanceDaysResponseSchema,
  createCompanyResponseSchema,
  errorResponseSchema,
  memberSchema,
  TENANT_HEADER,
  type DayStatus,
} from '@workforce/validators';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../app.ts';
import { db, pool } from '../../lib/db.ts';
import { pointEwkt } from '../projects/sites/service.ts';
import { runDailyAttendance } from './days-service.ts';
import { computeDay, zonedInstant, type DayEvent, type DayShift } from './days.ts';

const TZ = 'Asia/Kolkata';
const SHIFT: DayShift = {
  id: newId(),
  name: 'General',
  startTime: '09:00',
  endTime: '18:00',
  graceMinutes: 10,
  halfDayMinutes: 240,
  weeklyOff: [7],
};
/** A local IST time on a date as an instant. */
const at = (date: string, time: string) => zonedInstant(date, time, TZ);
const day = (date: string, pairs: [string, string | null][], isHoliday = false) => {
  const events: DayEvent[] = [];
  for (const [inAt, outAt] of pairs) {
    events.push({ type: 'check_in', capturedAt: at(date, inAt) });
    if (outAt) events.push({ type: 'check_out', capturedAt: at(date, outAt) });
  }
  return computeDay({
    date,
    timezone: TZ,
    shift: SHIFT,
    isHoliday,
    events,
    now: new Date('2026-12-09T12:00:00Z'),
  });
};

describe('day rules', () => {
  it('turns local shift times into instants', () => {
    expect(at('2026-11-02', '09:00').toISOString()).toBe('2026-11-02T03:30:00.000Z');
    expect(zonedInstant('2026-07-01', '09:00', 'Europe/London').toISOString()).toBe(
      '2026-07-01T08:00:00.000Z',
    );
  });

  it('marks absence only on working days', () => {
    expect(day('2026-11-02', []).status).toBe('absent'); // Monday
    expect(day('2026-11-01', []).status).toBe('weekly_off'); // Sunday
    expect(day('2026-11-03', [], true)).toMatchObject({ status: 'holiday', dayType: 'holiday' });
  });

  it('allows the grace period, then marks late', () => {
    expect(day('2026-11-02', [['09:10', '18:00']])).toMatchObject({
      status: 'present',
      lateMinutes: 10,
    });
    expect(day('2026-11-02', [['09:11', '18:00']])).toMatchObject({
      status: 'late',
      lateMinutes: 11,
    });
  });

  it('counts half days and overtime from worked time', () => {
    expect(day('2026-11-02', [['09:00', '12:59']])).toMatchObject({
      status: 'half_day',
      workedMinutes: 239,
    });
    // A late check-in that is also short is a half day: the bigger problem wins.
    expect(day('2026-11-02', [['10:00', '13:00']]).status).toBe('half_day');
    expect(
      day('2026-11-02', [
        ['08:30', '13:00'],
        ['14:00', '20:00'],
      ]),
    ).toMatchObject({ status: 'present', workedMinutes: 630, overtimeMinutes: 90 });
  });

  it('counts work on an off day as overtime', () => {
    expect(day('2026-11-01', [['10:00', '14:00']])).toMatchObject({
      dayType: 'weekly_off',
      status: 'present',
      overtimeMinutes: 240,
    });
  });

  it('closes a forgotten check-out at the shift end and flags it', () => {
    expect(day('2026-11-02', [['09:00', null]])).toMatchObject({
      status: 'present',
      workedMinutes: 540,
      missingCheckOut: true,
      lastOut: null,
    });
    expect(day('2026-11-02', [['19:00', null]])).toMatchObject({
      status: 'half_day',
      workedMinutes: 0,
      missingCheckOut: true,
    });
  });

  const withLeave = (date: string, pairs: [string, string][], halfDay: boolean) =>
    computeDay({
      date,
      timezone: TZ,
      shift: SHIFT,
      isHoliday: false,
      events: pairs.flatMap(([i, o]) => [
        { type: 'check_in' as const, capturedAt: at(date, i) },
        { type: 'check_out' as const, capturedAt: at(date, o) },
      ]),
      now: new Date('2026-12-09T12:00:00Z'),
      leave: { leaveTypeId: SHIFT.id, halfDay },
    });

  it('marks approved leave on working days only', () => {
    expect(withLeave('2026-11-02', [], false)).toMatchObject({
      status: 'leave',
      leaveTypeId: SHIFT.id,
      leaveHalfDay: false,
    });
    // A Sunday stays a weekly off, and no leave is recorded on it.
    expect(withLeave('2026-11-01', [], false)).toMatchObject({
      status: 'weekly_off',
      leaveTypeId: null,
    });
  });

  it('expects only the other half on a half-day leave', () => {
    expect(withLeave('2026-11-02', [['14:00', '18:00']], true)).toMatchObject({
      status: 'present', // 4 h, and an afternoon start is not late
      lateMinutes: 0,
      leaveHalfDay: true,
    });
    expect(withLeave('2026-11-02', [['14:00', '16:00']], true).status).toBe('half_day');
    expect(withLeave('2026-11-02', [], true).status).toBe('absent');
  });
});

const json = { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' };

// Plan §8, S4 "done when": late/absent correct for a test month. Needs a migrated database.
describe.skipIf(!process.env.DATABASE_URL)('a test month (November 2026)', () => {
  const run = newId().slice(-8);
  const adminEmail = `d-admin-${run}@example.test`;
  let adminAuth: Record<string, string> = {};
  let workerAuth: Record<string, string> = {};
  let companyId = '';
  let workerId = '';
  let workerUserId = '';
  let otherWorkerId = '';

  const call = (auth: Record<string, string>, path: string, init: RequestInit = {}) =>
    app.request(`/api/v1${path}`, {
      ...init,
      headers: { ...json, ...auth, [TENANT_HEADER]: companyId },
    });
  const post = (auth: Record<string, string>, path: string, body: unknown) =>
    call(auth, path, { method: 'POST', body: JSON.stringify(body) });
  const getDays = async (auth: Record<string, string>, query: string) => {
    const res = await call(auth, `/attendance/days?${query}`);
    expect(res.status).toBe(200);
    return attendanceDaysResponseSchema.parse(await res.json());
  };

  async function addWorker(name: string, code: string) {
    const res = await post(adminAuth, '/members/workers', {
      name,
      employeeCode: code,
      pin: '4826',
    });
    expect(res.status).toBe(201);
    const member = memberSchema.parse(await res.json());
    // Joined before the test month, so no day of it is "before they joined".
    await db
      .update(memberships)
      .set({ createdAt: new Date('2026-10-01T00:00:00Z') })
      .where(eq(memberships.id, member.id));
    return member;
  }

  beforeAll(async () => {
    const signUp = await app.request('/api/v1/auth/sign-up/email', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        name: 'Dev Admin',
        email: adminEmail,
        password: 'correct horse battery',
      }),
    });
    adminAuth = { Authorization: `Bearer ${signUp.headers.get('set-auth-token')}` };
    const company = await app.request('/api/v1/companies', {
      method: 'POST',
      headers: { ...json, ...adminAuth },
      body: JSON.stringify({ name: `Days Co ${run}` }),
    });
    const created = createCompanyResponseSchema.parse(await company.json());
    companyId = created.company.id;

    const worker = await addWorker('Deepa Worker', `D-${run}`);
    workerId = worker.id;
    workerUserId = worker.userId;
    otherWorkerId = (await addWorker('Other Worker', `O-${run}`)).id;

    const login = await app.request('/api/v1/auth/pin-login', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        companyCode: created.company.slug,
        employeeCode: `D-${run}`,
        pin: '4826',
      }),
    });
    workerAuth = { Authorization: `Bearer ${login.headers.get('set-auth-token')}` };

    const project = await post(adminAuth, '/projects', { name: 'Tower', type: 'gps' });
    const projectId = ((await project.json()) as { id: string }).id;
    expect(
      (await post(adminAuth, '/holidays', { date: '2026-11-10', name: 'Diwali' })).status,
    ).toBe(201);

    // The month, as stored events (older than the 48 h window, so written directly).
    const pattern: Record<string, [string, string | null][]> = {
      '2026-11-03': [['09:25', '18:00']], // late
      '2026-11-04': [['09:10', '18:00']], // inside grace: present
      '2026-11-05': [['09:00', '12:30']], // half day
      '2026-11-06': [], // absent
      '2026-11-12': [['09:00', null]], // forgot to check out: present, flagged
      '2026-11-15': [['10:00', '14:00']], // Sunday work: present, 4 h overtime
      '2026-11-18': [['09:00', '20:00']], // 2 h overtime
      '2026-11-20': [], // absent
    };
    const rows = [];
    for (let d = 1; d <= 30; d++) {
      const date = `2026-11-${String(d).padStart(2, '0')}`;
      const sunday = new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
      const pairs = pattern[date] ?? (sunday || date === '2026-11-10' ? [] : [['08:55', '18:05']]);
      for (const [inAt, outAt] of pairs) {
        const base = {
          companyId,
          userId: workerUserId,
          projectId,
          location: pointEwkt([72.8777, 19.076]),
          accuracyM: 8,
          insideFence: true,
          distanceM: 0,
        };
        rows.push({
          ...base,
          clientId: newId(),
          type: 'check_in' as const,
          capturedAt: at(date, inAt),
        });
        if (outAt) {
          rows.push({
            ...base,
            clientId: newId(),
            type: 'check_out' as const,
            capturedAt: at(date, outAt),
          });
        }
      }
    }
    await db.insert(attendanceEvents).values(rows);
  });

  afterAll(async () => {
    if (companyId) {
      const people = await db
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(eq(memberships.companyId, companyId));
      await db.delete(attendanceDays).where(eq(attendanceDays.companyId, companyId));
      await db.delete(attendanceEvents).where(eq(attendanceEvents.companyId, companyId));
      await db.delete(projectMembers).where(eq(projectMembers.companyId, companyId));
      await db.delete(projectSites).where(eq(projectSites.companyId, companyId));
      await db.delete(projects).where(eq(projects.companyId, companyId));
      await db.delete(holidays).where(eq(holidays.companyId, companyId));
      await db.delete(workerProfiles).where(eq(workerProfiles.companyId, companyId));
      await db.delete(memberships).where(eq(memberships.companyId, companyId));
      await db.delete(shifts).where(eq(shifts.companyId, companyId));
      await db.delete(leaveTypes).where(eq(leaveTypes.companyId, companyId));
      await db.delete(companies).where(eq(companies.id, companyId));
      await db.delete(users).where(
        inArray(
          users.id,
          people.map((p) => p.userId),
        ),
      );
    }
    await pool.end();
  });

  it('gets every day of the month right', async () => {
    const month = await getDays(adminAuth, `from=2026-11-01&to=2026-11-30&workerId=${workerId}`);
    expect(month.items).toHaveLength(30);
    const byDate = new Map(month.items.map((d) => [d.date, d]));

    const tally: Partial<Record<DayStatus, number>> = {};
    for (const d of month.items) tally[d.status] = (tally[d.status] ?? 0) + 1;
    expect(tally).toEqual({
      present: 21, // 20 working days + the Sunday worked
      late: 1,
      half_day: 1,
      absent: 2,
      weekly_off: 4,
      holiday: 1,
    });

    expect(byDate.get('2026-11-03')).toMatchObject({ status: 'late', lateMinutes: 25 });
    expect(byDate.get('2026-11-04')).toMatchObject({ status: 'present', lateMinutes: 10 });
    expect(byDate.get('2026-11-05')).toMatchObject({ status: 'half_day', workedMinutes: 210 });
    expect(byDate.get('2026-11-10')).toMatchObject({ status: 'holiday', dayType: 'holiday' });
    expect(byDate.get('2026-11-12')).toMatchObject({ status: 'present', missingCheckOut: true });
    expect(byDate.get('2026-11-15')).toMatchObject({
      dayType: 'weekly_off',
      status: 'present',
      overtimeMinutes: 240,
    });
    expect(byDate.get('2026-11-18')).toMatchObject({ overtimeMinutes: 120, shiftName: 'General' });
    expect(byDate.get('2026-11-02')).toMatchObject({
      status: 'present',
      workedMinutes: 550,
      overtimeMinutes: 10,
      firstIn: '2026-11-02T03:25:00.000Z',
    });
  });

  it('shows workers only their own days', async () => {
    const mine = await getDays(
      workerAuth,
      `from=2026-11-01&to=2026-11-07&workerId=${otherWorkerId}`,
    );
    expect(new Set(mine.items.map((d) => d.workerId))).toEqual(new Set([workerId]));
    const everyone = await getDays(adminAuth, 'from=2026-11-01&to=2026-11-07');
    expect(everyone.items).toHaveLength(14);
  });

  it('recomputes a day when a holiday is added, and from the nightly job', async () => {
    expect(
      (await post(adminAuth, '/holidays', { date: '2026-11-06', name: 'Local fair' })).status,
    ).toBe(201);
    const after = await getDays(adminAuth, `from=2026-11-06&to=2026-11-06&workerId=${workerId}`);
    expect(after.items[0]).toMatchObject({ status: 'holiday' });

    // The job is idempotent and covers every company.
    const result = await runDailyAttendance();
    expect(result.companies).toBeGreaterThan(0);
    const again = await getDays(adminAuth, `from=2026-11-01&to=2026-11-30&workerId=${workerId}`);
    expect(again.items.filter((d) => d.status === 'absent')).toHaveLength(1);
  });

  it('cuts the range at yesterday and refuses long ranges', async () => {
    const future = await getDays(adminAuth, `from=2026-11-28&to=2027-01-15&workerId=${workerId}`);
    expect(future.to < '2027-01-15').toBe(true);
    expect(future.items.every((d) => d.date <= future.to)).toBe(true);
    const long = await call(adminAuth, '/attendance/days?from=2026-01-01&to=2026-12-31');
    expect(long.status).toBe(400);
    expect(errorResponseSchema.parse(await long.json()).code).toBe('VALIDATION_ERROR');
  });
});
