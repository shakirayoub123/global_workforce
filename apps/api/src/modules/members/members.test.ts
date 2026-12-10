import {
  companies,
  eq,
  inArray,
  memberships,
  newId,
  leaveTypes,
  shifts,
  users,
} from '@workforce/db';
import {
  createCompanyResponseSchema,
  errorResponseSchema,
  memberListResponseSchema,
  memberSchema,
  TENANT_HEADER,
} from '@workforce/validators';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../app.ts';
import { db, pool } from '../../lib/db.ts';

const json = { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' };

describe('GET /api/v1/members without a session', () => {
  it('returns 401', async () => {
    const res = await app.request('/api/v1/members', { headers: { [TENANT_HEADER]: newId() } });
    expect(res.status).toBe(401);
  });
});

// Integration: needs a migrated database in DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)('members', () => {
  const run = newId().slice(-8);
  type Person = { email: string; userId: string; auth: Record<string, string> };
  const people: Record<'admin' | 'manager' | 'worker' | 'outsider', Person> = {
    admin: { email: `m-admin-${run}@example.test`, userId: '', auth: {} },
    manager: { email: `m-manager-${run}@example.test`, userId: '', auth: {} },
    worker: { email: `m-worker-${run}@example.test`, userId: '', auth: {} },
    outsider: { email: `m-outsider-${run}@example.test`, userId: '', auth: {} },
  };
  const companyIds: string[] = [];
  let companyId = '';
  let otherCompanyId = '';
  const membershipOf: Record<string, string> = {};

  async function signUp(p: Person, name: string) {
    const res = await app.request('/api/v1/auth/sign-up/email', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ name, email: p.email, password: 'correct horse battery' }),
    });
    expect(res.status).toBe(200);
    p.auth = { Authorization: `Bearer ${res.headers.get('set-auth-token')}` };
    const [user] = await db.select().from(users).where(eq(users.email, p.email));
    p.userId = user!.id;
  }

  async function createCompany(p: Person, name: string) {
    const res = await app.request('/api/v1/companies', {
      method: 'POST',
      headers: { ...json, ...p.auth },
      body: JSON.stringify({ name }),
    });
    expect(res.status).toBe(201);
    const body = createCompanyResponseSchema.parse(await res.json());
    companyIds.push(body.company.id);
    return body;
  }

  beforeAll(async () => {
    await signUp(people.admin, 'Asha Admin');
    await signUp(people.manager, 'Manoj Manager');
    await signUp(people.worker, 'Wasim Worker');
    await signUp(people.outsider, 'Omar Outsider');

    const a = await createCompany(people.admin, `Members Co ${run}`);
    companyId = a.company.id;
    membershipOf.admin = a.membership.id;
    const b = await createCompany(people.outsider, `Other Co ${run}`);
    otherCompanyId = b.company.id;
    membershipOf.outsider = b.membership.id;

    // System setup: invitations arrive in S1.3, so add the other members directly.
    const rows = await db
      .insert(memberships)
      .values([
        { companyId, userId: people.manager.userId, role: 'manager' },
        { companyId, userId: people.worker.userId, role: 'worker', employeeCode: `W-${run}` },
      ])
      .returning({ id: memberships.id, role: memberships.role });
    for (const r of rows) membershipOf[r.role] = r.id;
  });

  afterAll(async () => {
    if (companyIds.length) {
      await db.delete(memberships).where(inArray(memberships.companyId, companyIds));
      await db.delete(shifts).where(inArray(shifts.companyId, companyIds));
      await db.delete(leaveTypes).where(inArray(leaveTypes.companyId, companyIds));
      await db.delete(companies).where(inArray(companies.id, companyIds));
    }
    const ids = Object.values(people)
      .map((p) => p.userId)
      .filter(Boolean);
    if (ids.length) await db.delete(users).where(inArray(users.id, ids));
    await pool.end();
  });

  const call = (p: Person, path: string, init: RequestInit = {}, company = companyId) =>
    app.request(`/api/v1/members${path}`, {
      ...init,
      headers: { ...json, ...p.auth, [TENANT_HEADER]: company },
    });
  const patch = (p: Person, id: string, body: unknown) =>
    call(p, `/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
  const errorCode = async (res: Response) => errorResponseSchema.parse(await res.json()).code;

  it('lists the company’s members for admins and managers, admins first', async () => {
    for (const p of [people.admin, people.manager]) {
      const res = await call(p, '');
      expect(res.status).toBe(200);
      const { items } = memberListResponseSchema.parse(await res.json());
      expect(items.map((m) => m.email)).toEqual([
        people.admin.email,
        people.manager.email,
        people.worker.email,
      ]);
      expect(items[2]).toMatchObject({ role: 'worker', employeeCode: `W-${run}` });
    }
  });

  it('refuses workers', async () => {
    const res = await call(people.worker, '');
    expect(res.status).toBe(403);
    expect(await errorCode(res)).toBe('FORBIDDEN');
  });

  it('gets one member, but not another company’s', async () => {
    const res = await call(people.manager, `/${membershipOf.worker}`);
    expect(res.status).toBe(200);
    expect(memberSchema.parse(await res.json()).name).toBe('Wasim Worker');

    const other = await call(people.admin, `/${membershipOf.outsider}`);
    expect(other.status).toBe(404);
  });

  it('lets only admins change members', async () => {
    const res = await patch(people.manager, membershipOf.worker!, { role: 'manager' });
    expect(res.status).toBe(403);
  });

  it('rejects an empty change and changes to yourself', async () => {
    expect((await patch(people.admin, membershipOf.worker!, {})).status).toBe(400);
    const self = await patch(people.admin, membershipOf.admin!, { role: 'worker' });
    expect(self.status).toBe(422);
    expect(await errorCode(self)).toBe('CANNOT_CHANGE_SELF');
  });

  it('cannot change a member of another company', async () => {
    const res = await patch(people.admin, membershipOf.outsider!, { status: 'disabled' });
    expect(res.status).toBe(404);
    const [row] = await db
      .select({ status: memberships.status })
      .from(memberships)
      .where(eq(memberships.id, membershipOf.outsider!));
    expect(row!.status).toBe('active');
  });

  it('changes a role, and a disabled member loses access', async () => {
    const promoted = await patch(people.admin, membershipOf.manager!, { role: 'admin' });
    expect(promoted.status).toBe(200);
    expect(memberSchema.parse(await promoted.json()).role).toBe('admin');
    // The new admin can now change other members.
    const viaNewAdmin = await patch(people.manager, membershipOf.admin!, { role: 'manager' });
    expect(viaNewAdmin.status).toBe(200);
    expect((await patch(people.manager, membershipOf.admin!, { role: 'admin' })).status).toBe(200);
    expect((await patch(people.admin, membershipOf.manager!, { role: 'manager' })).status).toBe(
      200,
    );

    const disabled = await patch(people.admin, membershipOf.manager!, { status: 'disabled' });
    expect(disabled.status).toBe(200);
    expect(memberSchema.parse(await disabled.json()).status).toBe('disabled');
    expect((await call(people.manager, '')).status).toBe(403);

    const enabled = await patch(people.admin, membershipOf.manager!, { status: 'active' });
    expect(enabled.status).toBe(200);
    expect((await call(people.manager, '')).status).toBe(200);
  });

  it('won’t switch people between PIN login (workers) and email login', async () => {
    for (const [id, role] of [
      [membershipOf.worker!, 'manager'],
      [membershipOf.manager!, 'worker'],
    ] as const) {
      const res = await patch(people.admin, id, { role });
      expect(res.status).toBe(422);
      expect(await errorCode(res)).toBe('ROLE_CHANGE_NOT_ALLOWED');
    }
  });

  it('keeps the outsider’s company separate', async () => {
    const res = await call(people.outsider, '', {}, otherCompanyId);
    const { items } = memberListResponseSchema.parse(await res.json());
    expect(items.map((m) => m.email)).toEqual([people.outsider.email]);
  });
});
