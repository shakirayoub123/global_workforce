import {
  companies,
  eq,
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
  memberListResponseSchema,
  memberSchema,
  meResponseSchema,
  PIN_MAX_ATTEMPTS,
  TENANT_HEADER,
  WORKER_EMAIL_DOMAIN,
} from '@workforce/validators';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../app.ts';
import { db, pool } from '../../lib/db.ts';

const json = { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' };

const pinLogin = (body: unknown) =>
  app.request('/api/v1/auth/pin-login', {
    method: 'POST',
    headers: json,
    body: JSON.stringify(body),
  });

describe('POST /api/v1/auth/pin-login', () => {
  it('rejects a malformed request', async () => {
    const res = await pinLogin({ companyCode: 'acme', employeeCode: 'W-1', pin: '12' });
    expect(res.status).toBe(400);
  });
});

// Integration: needs a migrated database in DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)('workers and PIN login', () => {
  const run = newId().slice(-8);
  const email = `pin-admin-${run}@example.test`;
  let adminAuth: Record<string, string> = {};
  let adminUserId = '';
  let companyId = '';
  let companyCode = '';
  let adminMembershipId = '';
  let workerId = '';
  const code = `w-${run}`;

  beforeAll(async () => {
    const res = await app.request('/api/v1/auth/sign-up/email', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ name: 'Pin Admin', email, password: 'correct horse battery' }),
    });
    expect(res.status).toBe(200);
    adminAuth = { Authorization: `Bearer ${res.headers.get('set-auth-token')}` };
    const [user] = await db.select().from(users).where(eq(users.email, email));
    adminUserId = user!.id;

    const created = await app.request('/api/v1/companies', {
      method: 'POST',
      headers: { ...json, ...adminAuth },
      body: JSON.stringify({ name: `Pin Co ${run}` }),
    });
    const body = createCompanyResponseSchema.parse(await created.json());
    companyId = body.company.id;
    companyCode = body.company.slug;
    adminMembershipId = body.membership.id;
  });

  afterAll(async () => {
    if (companyId) {
      const rows = await db
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(eq(memberships.companyId, companyId));
      await db.delete(workerProfiles).where(eq(workerProfiles.companyId, companyId));
      await db.delete(memberships).where(eq(memberships.companyId, companyId));
      await db.delete(shifts).where(eq(shifts.companyId, companyId));
      await db.delete(leaveTypes).where(eq(leaveTypes.companyId, companyId));
      await db.delete(companies).where(eq(companies.id, companyId));
      const ids = rows.map((r) => r.userId);
      if (ids.length) await db.delete(users).where(inArray(users.id, ids));
    }
    if (adminUserId) await db.delete(users).where(eq(users.id, adminUserId));
    await pool.end();
  });

  const asAdmin = (path: string, init: RequestInit = {}) =>
    app.request(`/api/v1/members${path}`, {
      ...init,
      headers: { ...json, ...adminAuth, [TENANT_HEADER]: companyId },
    });
  const addWorker = (body: unknown) =>
    asAdmin('/workers', { method: 'POST', body: JSON.stringify(body) });
  const resetPin = (id: string, pin: string) =>
    asAdmin(`/${id}/pin`, { method: 'PUT', body: JSON.stringify({ pin }) });
  const errorCode = async (res: Response) => errorResponseSchema.parse(await res.json()).code;
  const login = (pin: string) => pinLogin({ companyCode, employeeCode: code, pin });

  it('admin adds a worker with an employee code and PIN', async () => {
    const res = await addWorker({ name: 'Ravi Kumar', employeeCode: code, pin: '4821' });
    expect(res.status).toBe(201);
    const worker = memberSchema.parse(await res.json());
    workerId = worker.id;
    expect(worker).toMatchObject({
      name: 'Ravi Kumar',
      role: 'worker',
      status: 'active',
      employeeCode: code.toUpperCase(),
      pinLocked: false,
    });
    expect(worker.email.endsWith(`@${WORKER_EMAIL_DOMAIN}`)).toBe(true);

    const [row] = await db
      .select({ pinHash: memberships.pinHash })
      .from(memberships)
      .where(eq(memberships.id, workerId));
    expect(row!.pinHash).toMatch(/^\$argon2id\$/);
  });

  it('refuses a taken employee code and a guessable PIN', async () => {
    const taken = await addWorker({ name: 'Someone Else', employeeCode: code, pin: '5930' });
    expect(taken.status).toBe(409);
    expect(await errorCode(taken)).toBe('EMPLOYEE_CODE_TAKEN');
    const weak = await addWorker({ name: 'Someone Else', employeeCode: `x-${run}`, pin: '1234' });
    expect(weak.status).toBe(400);
  });

  it('the worker signs in with company code + employee code + PIN', async () => {
    // Codes are case-insensitive.
    const res = await pinLogin({
      companyCode: companyCode.toUpperCase(),
      employeeCode: code.toLowerCase(),
      pin: '4821',
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toContain('better-auth.session_token');
    const token = res.headers.get('set-auth-token');
    expect(token).toBeTruthy();
    const auth = { Authorization: `Bearer ${token}` };

    const me = meResponseSchema.parse(
      await (await app.request('/api/v1/me', { headers: auth })).json(),
    );
    expect(me.user.name).toBe('Ravi Kumar');
    expect(me.memberships).toEqual([
      expect.objectContaining({ companyId, role: 'worker', status: 'active' }),
    ]);

    // Workers can't see the team.
    const team = await app.request('/api/v1/members', {
      headers: { ...auth, [TENANT_HEADER]: companyId },
    });
    expect(team.status).toBe(403);
  });

  it('gives the same error for an unknown company, code or wrong PIN', async () => {
    for (const body of [
      { companyCode: `nope-${run}`, employeeCode: code, pin: '4821' },
      { companyCode, employeeCode: 'NOPE-1', pin: '4821' },
    ]) {
      const res = await pinLogin(body);
      expect(res.status).toBe(401);
      expect(await errorCode(res)).toBe('INVALID_CREDENTIALS');
    }
  });

  it(`locks the PIN after ${PIN_MAX_ATTEMPTS} wrong tries, until an admin resets it`, async () => {
    for (let i = 1; i < PIN_MAX_ATTEMPTS; i++) {
      const res = await login('9999');
      expect(res.status).toBe(401);
      expect(await errorCode(res)).toBe('INVALID_CREDENTIALS');
    }
    const last = await login('9999');
    expect(last.status).toBe(403);
    expect(await errorCode(last)).toBe('PIN_LOCKED');

    // Even the right PIN is refused now.
    expect(await errorCode(await login('4821'))).toBe('PIN_LOCKED');
    const list = memberListResponseSchema.parse(await (await asAdmin('')).json());
    expect(list.items.find((m) => m.id === workerId)?.pinLocked).toBe(true);

    const reset = await resetPin(workerId, '7305');
    expect(reset.status).toBe(200);
    expect(memberSchema.parse(await reset.json()).pinLocked).toBe(false);
    expect((await login('4821')).status).toBe(401);
    expect((await login('7305')).status).toBe(200);
  });

  it('a correct PIN resets the count of wrong ones', async () => {
    for (let i = 1; i < PIN_MAX_ATTEMPTS; i++) await login('9999');
    expect((await login('7305')).status).toBe(200);
    expect((await login('9999')).status).toBe(401);
    expect((await login('7305')).status).toBe(200);
  });

  it('a disabled worker cannot sign in', async () => {
    const off = await asAdmin(`/${workerId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'disabled' }),
    });
    expect(off.status).toBe(200);
    const res = await login('7305');
    expect(res.status).toBe(403);
    expect(await errorCode(res)).toBe('MEMBER_DISABLED');
  });

  it('only workers have PINs', async () => {
    const res = await resetPin(adminMembershipId, '7305');
    // Admins can't change their own membership either way; another admin gets NOT_A_WORKER.
    expect(res.status).toBe(422);
    expect(await errorCode(res)).toBe('NOT_A_WORKER');
  });
});
