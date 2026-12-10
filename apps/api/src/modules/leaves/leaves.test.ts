import {
  attendanceDays,
  companies,
  eq,
  holidays,
  inArray,
  leaveBalances,
  leaveRequests,
  leaveTypes,
  memberships,
  newId,
  shifts,
  users,
  workerProfiles,
} from '@workforce/db';
import {
  attendanceDaysResponseSchema,
  createCompanyResponseSchema,
  errorResponseSchema,
  leaveBalanceListResponseSchema,
  leaveBalanceSchema,
  leaveSchema,
  leaveTypeListResponseSchema,
  memberSchema,
  TENANT_HEADER,
} from '@workforce/validators';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../app.ts';
import { db, pool } from '../../lib/db.ts';
import { addDays, isoWeekday, localDate } from '../attendance/days.ts';

const TZ = 'Asia/Kolkata';
const json = { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' };

/** The `n`th most recent past day that is not a Sunday (the default shift's day off). */
function workday(n: number): string {
  let date = localDate(new Date(), TZ);
  let found = 0;
  while (found < n) {
    date = addDays(date, -1);
    if (isoWeekday(date) !== 7) found++;
  }
  return date;
}

/** A Monday at least two weeks ahead whose whole week falls in one year. */
function futureMonday(): string {
  let date = addDays(localDate(new Date(), TZ), 14);
  while (isoWeekday(date) !== 1 || date.slice(0, 4) !== addDays(date, 6).slice(0, 4)) {
    date = addDays(date, 1);
  }
  return date;
}

// Integration: needs a migrated database in DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)('leave', () => {
  const run = newId().slice(-8);
  let adminAuth: Record<string, string> = {};
  let workerAuth: Record<string, string> = {};
  let companyId = '';
  let workerId = '';
  const types: Record<string, string> = {};
  const monday = futureMonday();
  const year = Number(monday.slice(0, 4));

  const call = (auth: Record<string, string>, path: string, init: RequestInit = {}) =>
    app.request(`/api/v1${path}`, {
      ...init,
      headers: { ...json, ...auth, [TENANT_HEADER]: companyId },
    });
  const post = (auth: Record<string, string>, path: string, body: unknown) =>
    call(auth, path, { method: 'POST', body: JSON.stringify(body) });
  const errorCode = async (res: Response) => errorResponseSchema.parse(await res.json()).code;
  const balance = async (code: string, y = year) => {
    const res = await call(workerAuth, `/leave-balances?year=${y}`);
    const list = leaveBalanceListResponseSchema.parse(await res.json());
    return list.items.find((b) => b.leaveTypeCode === code)!;
  };
  const dayOf = async (date: string) => {
    const res = await call(
      adminAuth,
      `/attendance/days?from=${date}&to=${date}&workerId=${workerId}`,
    );
    return attendanceDaysResponseSchema.parse(await res.json()).items[0]!;
  };

  beforeAll(async () => {
    const signUp = await app.request('/api/v1/auth/sign-up/email', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        name: 'Lata Admin',
        email: `l-admin-${run}@example.test`,
        password: 'correct horse battery',
      }),
    });
    adminAuth = { Authorization: `Bearer ${signUp.headers.get('set-auth-token')}` };
    const company = await app.request('/api/v1/companies', {
      method: 'POST',
      headers: { ...json, ...adminAuth },
      body: JSON.stringify({ name: `Leave Co ${run}` }),
    });
    const created = createCompanyResponseSchema.parse(await company.json());
    companyId = created.company.id;

    const worker = await post(adminAuth, '/members/workers', {
      name: 'Lalit Worker',
      employeeCode: `L-${run}`,
      pin: '4826',
    });
    workerId = memberSchema.parse(await worker.json()).id;
    await db
      .update(memberships)
      .set({ createdAt: new Date(Date.now() - 90 * 86_400_000) })
      .where(eq(memberships.id, workerId));
    const login = await app.request('/api/v1/auth/pin-login', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        companyCode: created.company.slug,
        employeeCode: `L-${run}`,
        pin: '4826',
      }),
    });
    workerAuth = { Authorization: `Bearer ${login.headers.get('set-auth-token')}` };

    const list = leaveTypeListResponseSchema.parse(
      await (await call(workerAuth, '/leave-types')).json(),
    );
    for (const t of list.items) types[t.code] = t.id;
  });

  afterAll(async () => {
    if (companyId) {
      const people = await db
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(eq(memberships.companyId, companyId));
      await db.delete(leaveRequests).where(eq(leaveRequests.companyId, companyId));
      await db.delete(leaveBalances).where(eq(leaveBalances.companyId, companyId));
      await db.delete(attendanceDays).where(eq(attendanceDays.companyId, companyId));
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

  it('gives a new company the default leave types', () => {
    expect(Object.keys(types).sort()).toEqual(['CL', 'LWP', 'SL']);
  });

  it('charges only working days, holds them while pending, and checks the balance', async () => {
    // Wednesday becomes a holiday; Sunday is the weekly off: 7 dates, 5 working days.
    await post(adminAuth, '/holidays', { date: addDays(monday, 2), name: 'Test holiday' });
    const res = await post(workerAuth, '/leaves', {
      leaveTypeId: types.CL,
      from: monday,
      to: addDays(monday, 6),
      reason: 'Family wedding',
    });
    expect(res.status).toBe(201);
    const leave = leaveSchema.parse(await res.json());
    expect(leave).toMatchObject({ status: 'pending', days: 5, leaveTypeCode: 'CL' });
    expect(await balance('CL')).toMatchObject({ quota: 12, used: 0, pending: 5, available: 7 });

    const overlap = await post(workerAuth, '/leaves', {
      leaveTypeId: types.SL,
      from: addDays(monday, 5), // Saturday, a working day
      to: addDays(monday, 5),
      reason: 'Overlapping',
    });
    expect(await errorCode(overlap)).toBe('OVERLAPS');

    const tooMuch = await post(workerAuth, '/leaves', {
      leaveTypeId: types.CL,
      from: addDays(monday, 7),
      to: addDays(monday, 15), // 8 working days, 7 left
      reason: 'Long trip',
    });
    expect(tooMuch.status).toBe(422);
    expect(await errorCode(tooMuch)).toBe('NOT_ENOUGH_BALANCE');

    // Workers can't decide; a rejection needs a note.
    expect(
      (await post(workerAuth, `/leaves/${leave.id}/decision`, { decision: 'approve' })).status,
    ).toBe(403);
    expect(
      (await post(adminAuth, `/leaves/${leave.id}/decision`, { decision: 'reject' })).status,
    ).toBe(400);

    const ok = await post(adminAuth, `/leaves/${leave.id}/decision`, { decision: 'approve' });
    expect(leaveSchema.parse(await ok.json())).toMatchObject({
      status: 'approved',
      decidedByName: 'Lata Admin',
    });
    expect(await balance('CL')).toMatchObject({ used: 5, pending: 0, available: 7 });

    // Not started yet: the worker may still cancel it, and the days come back.
    const cancel = await post(workerAuth, `/leaves/${leave.id}/cancel`, {});
    expect(leaveSchema.parse(await cancel.json()).status).toBe('cancelled');
    expect(await balance('CL')).toMatchObject({ used: 0, pending: 0, available: 12 });
  });

  it('refuses a lone weekly off and leave across two years', async () => {
    const sunday = await post(workerAuth, '/leaves', {
      leaveTypeId: types.CL,
      from: addDays(monday, 6),
      to: addDays(monday, 6),
      reason: 'Only a Sunday',
    });
    expect(await errorCode(sunday)).toBe('NO_WORKING_DAYS');
    const across = await post(workerAuth, '/leaves', {
      leaveTypeId: types.CL,
      from: `${year}-12-31`,
      to: `${year + 1}-01-01`,
      reason: 'New year',
    });
    expect(across.status).toBe(400);
  });

  it('marks approved past leave on the attendance day', async () => {
    const sick = workday(2);
    const res = await post(workerAuth, '/leaves', {
      leaveTypeId: types.SL,
      from: sick,
      to: sick,
      reason: 'Fever',
    });
    const leave = leaveSchema.parse(await res.json());
    expect((await dayOf(sick)).status).toBe('absent'); // still waiting

    await post(adminAuth, `/leaves/${leave.id}/decision`, { decision: 'approve' });
    expect(await dayOf(sick)).toMatchObject({
      status: 'leave',
      leaveTypeName: 'Sick leave',
      leaveHalfDay: false,
    });

    // Started: only staff can cancel it now.
    expect(await errorCode(await post(workerAuth, `/leaves/${leave.id}/cancel`, {}))).toBe(
      'ALREADY_STARTED',
    );
    await post(adminAuth, `/leaves/${leave.id}/cancel`, {});
    expect(await dayOf(sick)).toMatchObject({ status: 'absent', leaveTypeId: null });
  });

  it('lets staff record a half day directly', async () => {
    const date = workday(3);
    const missing = await post(adminAuth, '/leaves', {
      leaveTypeId: types.CL,
      from: date,
      to: date,
      halfDay: true,
      reason: 'Bank work in the morning',
    });
    expect(await errorCode(missing)).toBe('WORKER_REQUIRED');

    const res = await post(adminAuth, '/leaves', {
      leaveTypeId: types.CL,
      from: date,
      to: date,
      halfDay: true,
      reason: 'Bank work in the morning',
      workerId,
    });
    expect(res.status).toBe(201);
    expect(leaveSchema.parse(await res.json())).toMatchObject({
      status: 'approved',
      byStaff: true,
      days: 0.5,
    });
    // Nothing recorded for the other half: absent, with the half day of leave noted.
    expect(await dayOf(date)).toMatchObject({ status: 'absent', leaveHalfDay: true });
    expect(await balance('CL', Number(date.slice(0, 4)))).toMatchObject({ used: 0.5 });
  });

  it('lets admins set a worker’s quota; unpaid leave has no limit', async () => {
    const forbidden = await call(workerAuth, '/leave-balances', {
      method: 'PUT',
      body: JSON.stringify({ workerId, leaveTypeId: types.CL, year, days: 20 }),
    });
    expect(forbidden.status).toBe(403);

    const res = await call(adminAuth, '/leave-balances', {
      method: 'PUT',
      body: JSON.stringify({ workerId, leaveTypeId: types.CL, year, days: 15.5 }),
    });
    expect(leaveBalanceSchema.parse(await res.json())).toMatchObject({
      quota: 15.5,
      adjusted: true,
    });
    expect(await balance('LWP')).toMatchObject({ quota: null, available: null });
  });
});
