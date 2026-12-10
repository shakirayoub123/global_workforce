import {
  attendanceDays,
  attendanceEvents,
  companies,
  eq,
  inArray,
  memberships,
  newId,
  projects,
  regularizationRequests,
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
  regularizationListResponseSchema,
  regularizationSchema,
  TENANT_HEADER,
} from '@workforce/validators';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../app.ts';
import { db, pool } from '../../lib/db.ts';
import { addDays, isoWeekday, localDate, zonedInstant } from '../attendance/days.ts';
import { pointEwkt } from '../projects/sites/service.ts';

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

// Integration: needs a migrated database in DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)('regularisation', () => {
  const run = newId().slice(-8);
  const adminEmail = `r-admin-${run}@example.test`;
  let adminAuth: Record<string, string> = {};
  let workerAuth: Record<string, string> = {};
  let companyId = '';
  let workerId = '';
  let workerUserId = '';
  const forgotOut = workday(2); // checked in, never out
  const noRecord = workday(3); // nothing recorded
  const another = workday(4);

  const call = (auth: Record<string, string>, path: string, init: RequestInit = {}) =>
    app.request(`/api/v1${path}`, {
      ...init,
      headers: { ...json, ...auth, [TENANT_HEADER]: companyId },
    });
  const post = (auth: Record<string, string>, path: string, body: unknown) =>
    call(auth, path, { method: 'POST', body: JSON.stringify(body) });
  const errorCode = async (res: Response) => errorResponseSchema.parse(await res.json()).code;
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
        name: 'Rita Admin',
        email: adminEmail,
        password: 'correct horse battery',
      }),
    });
    adminAuth = { Authorization: `Bearer ${signUp.headers.get('set-auth-token')}` };
    const company = await app.request('/api/v1/companies', {
      method: 'POST',
      headers: { ...json, ...adminAuth },
      body: JSON.stringify({ name: `Reg Co ${run}` }),
    });
    const created = createCompanyResponseSchema.parse(await company.json());
    companyId = created.company.id;

    const worker = await post(adminAuth, '/members/workers', {
      name: 'Ravi Worker',
      employeeCode: `R-${run}`,
      pin: '4826',
    });
    const member = memberSchema.parse(await worker.json());
    workerId = member.id;
    workerUserId = member.userId;
    const login = await app.request('/api/v1/auth/pin-login', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        companyCode: created.company.slug,
        employeeCode: `R-${run}`,
        pin: '4826',
      }),
    });
    workerAuth = { Authorization: `Bearer ${login.headers.get('set-auth-token')}` };

    const project = await post(adminAuth, '/projects', { name: 'Site', type: 'gps' });
    const projectId = ((await project.json()) as { id: string }).id;
    await db.insert(attendanceEvents).values({
      companyId,
      userId: workerUserId,
      projectId,
      clientId: newId(),
      type: 'check_in',
      capturedAt: zonedInstant(forgotOut, '09:00', TZ),
      location: pointEwkt([72.8777, 19.076]),
      accuracyM: 8,
      insideFence: true,
      distanceM: 0,
    });
    // Backdate joining only now. The nightly roll-up in days.test.ts may run at any
    // moment for every company; before this, the worker has no past days for it to store
    // without the event above (inserted directly, so nothing recomputes the day).
    await db
      .update(memberships)
      .set({ createdAt: new Date(Date.now() - 90 * 86_400_000) })
      .where(eq(memberships.id, workerId));
  });

  afterAll(async () => {
    if (companyId) {
      const people = await db
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(eq(memberships.companyId, companyId));
      await db
        .delete(regularizationRequests)
        .where(eq(regularizationRequests.companyId, companyId));
      await db.delete(attendanceDays).where(eq(attendanceDays.companyId, companyId));
      await db.delete(attendanceEvents).where(eq(attendanceEvents.companyId, companyId));
      await db.delete(projects).where(eq(projects.companyId, companyId));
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

  it('fixes a forgotten check-out once a manager approves', async () => {
    expect(await dayOf(forgotOut)).toMatchObject({ missingCheckOut: true, regularized: false });

    const res = await post(workerAuth, '/regularizations', {
      date: forgotOut,
      checkOut: '18:00',
      reason: 'Phone battery died at the end of the day',
    });
    expect(res.status).toBe(201);
    const request = regularizationSchema.parse(await res.json());
    expect(request).toMatchObject({
      status: 'pending',
      workerName: 'Ravi Worker',
      byStaff: false,
      checkInAt: null,
      checkOutAt: zonedInstant(forgotOut, '18:00', TZ).toISOString(),
    });
    // Waiting: the day is unchanged.
    expect((await dayOf(forgotOut)).regularized).toBe(false);

    const again = await post(workerAuth, '/regularizations', {
      date: forgotOut,
      checkOut: '17:00',
      reason: 'Second try at the same day',
    });
    expect(await errorCode(again)).toBe('PENDING_EXISTS');

    // Workers can't decide.
    const self = await post(workerAuth, `/regularizations/${request.id}/decision`, {
      decision: 'approve',
    });
    expect(self.status).toBe(403);

    const ok = await post(adminAuth, `/regularizations/${request.id}/decision`, {
      decision: 'approve',
    });
    expect(ok.status).toBe(200);
    expect(regularizationSchema.parse(await ok.json())).toMatchObject({
      status: 'approved',
      decidedByName: 'Rita Admin',
      dayStatus: 'present',
    });
    expect(await dayOf(forgotOut)).toMatchObject({
      status: 'present',
      regularized: true,
      missingCheckOut: false,
      workedMinutes: 540,
      lastOut: zonedInstant(forgotOut, '18:00', TZ).toISOString(),
    });

    const twice = await post(adminAuth, `/regularizations/${request.id}/decision`, {
      decision: 'reject',
      note: 'Too late',
    });
    expect(await errorCode(twice)).toBe('NOT_PENDING');
  });

  it('needs a check-in time when nothing was recorded', async () => {
    const res = await post(workerAuth, '/regularizations', {
      date: noRecord,
      checkOut: '18:00',
      reason: 'Forgot everything that day',
    });
    expect(await errorCode(res)).toBe('CHECK_IN_NEEDED');
  });

  it('refuses today, the far past, and bad times', async () => {
    const today = localDate(new Date(), TZ);
    const body = { checkIn: '09:00', checkOut: '18:00', reason: 'GPS did not work' };
    expect(
      await errorCode(await post(workerAuth, '/regularizations', { ...body, date: today })),
    ).toBe('DATE_NOT_PAST');
    expect(
      await errorCode(
        await post(workerAuth, '/regularizations', { ...body, date: addDays(today, -40) }),
      ),
    ).toBe('TOO_OLD');
    const backwards = await post(workerAuth, '/regularizations', {
      ...body,
      date: noRecord,
      checkIn: '18:00',
      checkOut: '09:00',
    });
    expect(backwards.status).toBe(400);
  });

  it('rejects with a note the worker can read, and lets workers withdraw', async () => {
    const res = await post(workerAuth, '/regularizations', {
      date: noRecord,
      checkIn: '09:00',
      checkOut: '18:00',
      reason: 'GPS would not find me at the gate',
    });
    const request = regularizationSchema.parse(await res.json());

    const noNote = await post(adminAuth, `/regularizations/${request.id}/decision`, {
      decision: 'reject',
    });
    expect(noNote.status).toBe(400);
    await post(adminAuth, `/regularizations/${request.id}/decision`, {
      decision: 'reject',
      note: 'You were on leave that day',
    });
    const mine = regularizationListResponseSchema.parse(
      await (await call(workerAuth, '/regularizations')).json(),
    );
    expect(mine.items.find((r) => r.id === request.id)).toMatchObject({
      status: 'rejected',
      decisionNote: 'You were on leave that day',
    });
    expect((await dayOf(noRecord)).status).toBe('absent');

    const withdrawn = await post(workerAuth, '/regularizations', {
      date: another,
      checkIn: '09:00',
      reason: 'Checked in late by mistake',
    });
    const w = regularizationSchema.parse(await withdrawn.json());
    const cancel = await post(workerAuth, `/regularizations/${w.id}/cancel`, {});
    expect(regularizationSchema.parse(await cancel.json()).status).toBe('cancelled');
    expect((await post(workerAuth, `/regularizations/${w.id}/cancel`, {})).status).toBe(404);
  });

  it('lets staff fix a day directly', async () => {
    const missing = await post(adminAuth, '/regularizations', {
      date: noRecord,
      checkIn: '09:30',
      checkOut: '18:00',
      reason: 'Worked at the client office',
    });
    expect(await errorCode(missing)).toBe('WORKER_REQUIRED');

    const res = await post(adminAuth, '/regularizations', {
      date: noRecord,
      checkIn: '09:30',
      checkOut: '18:00',
      reason: 'Worked at the client office',
      workerId,
    });
    expect(res.status).toBe(201);
    expect(regularizationSchema.parse(await res.json())).toMatchObject({
      status: 'approved',
      byStaff: true,
      requestedByName: 'Rita Admin',
    });
    expect(await dayOf(noRecord)).toMatchObject({
      status: 'late', // 09:30 is past 09:00 + 10 min grace
      lateMinutes: 30,
      workedMinutes: 510,
      regularized: true,
    });

    const pending = regularizationListResponseSchema.parse(
      await (await call(adminAuth, '/regularizations?status=approved')).json(),
    );
    expect(pending.items.every((r) => r.status === 'approved')).toBe(true);
    expect(pending.items).toHaveLength(2);
  });
});
