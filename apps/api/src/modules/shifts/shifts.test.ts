import {
  companies,
  eq,
  holidays,
  inArray,
  memberships,
  newId,
  leaveTypes,
  shifts,
  users,
  workerProfiles,
} from '@workforce/db';
import {
  createCompanyResponseSchema,
  errorResponseSchema,
  holidayListResponseSchema,
  holidaySchema,
  memberSchema,
  shiftListResponseSchema,
  shiftSchema,
  TENANT_HEADER,
  workerSchema,
} from '@workforce/validators';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../app.ts';
import { db, pool } from '../../lib/db.ts';

const json = { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' };

// Integration: needs a migrated database in DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)('shifts and holidays', () => {
  const run = newId().slice(-8);
  const adminEmail = `s-admin-${run}@example.test`;
  const companyIds: string[] = [];
  let adminAuth: Record<string, string> = {};
  let workerAuth: Record<string, string> = {};
  let companyId = '';
  let otherCompanyId = '';
  let workerId = '';

  const call = (
    auth: Record<string, string>,
    path: string,
    init: RequestInit = {},
    cid = companyId,
  ) =>
    app.request(`/api/v1${path}`, { ...init, headers: { ...json, ...auth, [TENANT_HEADER]: cid } });
  const send = (auth: Record<string, string>, method: string, path: string, body?: unknown) =>
    call(auth, path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const errorCode = async (res: Response) => errorResponseSchema.parse(await res.json()).code;
  const listShifts = async () =>
    shiftListResponseSchema.parse(await (await call(adminAuth, '/shifts')).json()).items;

  async function createCompany(name: string) {
    const res = await app.request('/api/v1/companies', {
      method: 'POST',
      headers: { ...json, ...adminAuth },
      body: JSON.stringify({ name }),
    });
    const created = createCompanyResponseSchema.parse(await res.json());
    companyIds.push(created.company.id);
    return created.company;
  }

  beforeAll(async () => {
    const signUp = await app.request('/api/v1/auth/sign-up/email', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        name: 'Sara Admin',
        email: adminEmail,
        password: 'correct horse battery',
      }),
    });
    expect(signUp.status).toBe(200);
    adminAuth = { Authorization: `Bearer ${signUp.headers.get('set-auth-token')}` };

    const company = await createCompany(`Shift Co ${run}`);
    companyId = company.id;
    otherCompanyId = (await createCompany(`Other Shift Co ${run}`)).id;

    const worker = await send(adminAuth, 'POST', '/members/workers', {
      name: 'Sunil Worker',
      employeeCode: `S-${run}`,
      pin: '4826',
    });
    expect(worker.status).toBe(201);
    workerId = memberSchema.parse(await worker.json()).id;
    const login = await app.request('/api/v1/auth/pin-login', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ companyCode: company.slug, employeeCode: `S-${run}`, pin: '4826' }),
    });
    workerAuth = { Authorization: `Bearer ${login.headers.get('set-auth-token')}` };
  });

  afterAll(async () => {
    if (companyIds.length) {
      const people = await db
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(inArray(memberships.companyId, companyIds));
      await db.delete(workerProfiles).where(inArray(workerProfiles.companyId, companyIds));
      await db.delete(memberships).where(inArray(memberships.companyId, companyIds));
      await db.delete(holidays).where(inArray(holidays.companyId, companyIds));
      await db.delete(shifts).where(inArray(shifts.companyId, companyIds));
      await db.delete(leaveTypes).where(inArray(leaveTypes.companyId, companyIds));
      await db.delete(companies).where(inArray(companies.id, companyIds));
      await db.delete(users).where(
        inArray(
          users.id,
          people.map((p) => p.userId),
        ),
      );
    }
    await db.delete(users).where(eq(users.email, adminEmail));
    await pool.end();
  });

  it('gives every new company a default General shift', async () => {
    const items = await listShifts();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: 'General',
      startTime: '09:00',
      endTime: '18:00',
      graceMinutes: 10,
      halfDayMinutes: 240,
      weeklyOff: [7],
      isDefault: true,
      workerCount: 0,
    });
  });

  it('is managed by admins only', async () => {
    expect((await call(workerAuth, '/shifts')).status).toBe(403);
    const res = await send(workerAuth, 'POST', '/shifts', {
      name: 'Night',
      startTime: '08:00',
      endTime: '12:00',
    });
    expect(res.status).toBe(403);
  });

  it('creates shifts, refusing ones that end before they start', async () => {
    const bad = await send(adminAuth, 'POST', '/shifts', {
      name: 'Night',
      startTime: '22:00',
      endTime: '06:00',
    });
    expect(bad.status).toBe(400);

    const res = await send(adminAuth, 'POST', '/shifts', {
      name: 'Early',
      startTime: '07:00',
      endTime: '15:30',
      graceMinutes: 5,
      weeklyOff: [7, 6, 7],
    });
    expect(res.status).toBe(201);
    expect(shiftSchema.parse(await res.json())).toMatchObject({
      name: 'Early',
      weeklyOff: [6, 7],
      isDefault: false,
    });

    const id = (await listShifts()).find((s) => s.name === 'Early')!.id;
    const flipped = await send(adminAuth, 'PATCH', `/shifts/${id}`, { endTime: '06:00' });
    expect(await errorCode(flipped)).toBe('SHIFT_ENDS_BEFORE_START');
  });

  it('moves the default, and never deletes it', async () => {
    const early = (await listShifts()).find((s) => s.name === 'Early')!;
    const res = await send(adminAuth, 'PATCH', `/shifts/${early.id}`, { isDefault: true });
    expect(shiftSchema.parse(await res.json()).isDefault).toBe(true);
    const items = await listShifts();
    expect(items.map((s) => [s.name, s.isDefault])).toEqual([
      ['Early', true],
      ['General', false],
    ]);
    const del = await send(adminAuth, 'DELETE', `/shifts/${early.id}`);
    expect(del.status).toBe(409);
    expect(await errorCode(del)).toBe('DEFAULT_SHIFT');
  });

  it("assigns a worker's shift, and moves them to the default when it is deleted", async () => {
    const general = (await listShifts()).find((s) => s.name === 'General')!;
    const res = await send(adminAuth, 'PUT', `/workers/${workerId}/profile`, {
      shiftId: general.id,
    });
    expect(res.status).toBe(200);
    expect(workerSchema.parse(await res.json()).profile.shiftId).toBe(general.id);
    expect((await listShifts()).find((s) => s.id === general.id)!.workerCount).toBe(1);

    // Another company's shift is not found here.
    const [foreign] = await db
      .select({ id: shifts.id })
      .from(shifts)
      .where(eq(shifts.companyId, otherCompanyId));
    const other = await send(adminAuth, 'PUT', `/workers/${workerId}/profile`, {
      shiftId: foreign!.id,
    });
    expect(other.status).toBe(404);

    expect((await send(adminAuth, 'DELETE', `/shifts/${general.id}`)).status).toBe(204);
    expect((await listShifts()).map((s) => s.name)).toEqual(['Early']);
    const worker = workerSchema.parse(await (await call(adminAuth, `/workers/${workerId}`)).json());
    expect(worker.profile.shiftId).toBeNull();
  });

  it('keeps a holiday calendar, one holiday per date', async () => {
    const add = (date: string, name: string) =>
      send(adminAuth, 'POST', '/holidays', { date, name });
    const res = await add('2026-08-15', 'Independence Day');
    expect(res.status).toBe(201);
    const holiday = holidaySchema.parse(await res.json());
    expect((await add('2026-08-15', 'Again')).status).toBe(409);
    expect((await add('2027-01-26', 'Republic Day')).status).toBe(201);
    expect(
      (await send(workerAuth, 'POST', '/holidays', { date: '2026-10-02', name: 'X' })).status,
    ).toBe(403);

    // Workers can read the calendar; a year filter picks one year.
    const list = holidayListResponseSchema.parse(
      await (await call(workerAuth, '/holidays?year=2026')).json(),
    );
    expect(list.year).toBe(2026);
    expect(list.items.map((h) => h.name)).toEqual(['Independence Day']);

    expect((await send(adminAuth, 'DELETE', `/holidays/${holiday.id}`)).status).toBe(204);
    expect((await send(adminAuth, 'DELETE', `/holidays/${holiday.id}`)).status).toBe(404);
    // The date is free again once removed.
    expect((await add('2026-08-15', 'Independence Day')).status).toBe(201);
  });
});
