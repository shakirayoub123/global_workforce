import {
  companies,
  eq,
  inArray,
  invitations,
  memberships,
  newId,
  leaveTypes,
  shifts,
  users,
} from '@workforce/db';
import {
  acceptInvitationResponseSchema,
  createCompanyResponseSchema,
  createInvitationResponseSchema,
  errorResponseSchema,
  invitationListResponseSchema,
  invitationPreviewSchema,
  memberListResponseSchema,
  TENANT_HEADER,
} from '@workforce/validators';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../app.ts';
import { db, pool } from '../../lib/db.ts';

const json = { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' };
const fakeToken = 'A'.repeat(43);

describe('invitations without a session', () => {
  it('requires sign-in to invite or accept', async () => {
    const invite = await app.request('/api/v1/invitations', {
      method: 'POST',
      headers: { ...json, [TENANT_HEADER]: newId() },
      body: JSON.stringify({ email: 'a@example.test', role: 'manager' }),
    });
    expect(invite.status).toBe(401);
    const accept = await app.request('/api/v1/invitations/accept', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ token: fakeToken }),
    });
    expect(accept.status).toBe(401);
  });

  it('rejects a malformed link', async () => {
    const res = await app.request('/api/v1/invitations/token/not-a-token');
    expect(res.status).toBe(400);
  });
});

// Integration: needs a migrated database in DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)('invitations', () => {
  const run = newId().slice(-8);
  type Person = { email: string; userId: string; auth: Record<string, string> };
  const person = (role: string): Person => ({
    email: `i-${role}-${run}@example.test`,
    userId: '',
    auth: {},
  });
  const admin = person('admin');
  const manager = person('manager');
  const invitee = person('invitee');
  const stranger = person('stranger');
  const companyIds: string[] = [];
  let companyId = '';
  let strangerCompanyId = '';

  async function signUp(p: Person) {
    const res = await app.request('/api/v1/auth/sign-up/email', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        name: `Person ${run}`,
        email: p.email,
        password: 'correct horse battery',
      }),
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
    const { company } = createCompanyResponseSchema.parse(await res.json());
    companyIds.push(company.id);
    return company.id;
  }

  beforeAll(async () => {
    for (const p of [admin, manager, invitee, stranger]) await signUp(p);
    companyId = await createCompany(admin, `Invite Co ${run}`);
    strangerCompanyId = await createCompany(stranger, `Stranger Co ${run}`);
    // System setup: a manager in the admin's company.
    await db.insert(memberships).values({ companyId, userId: manager.userId, role: 'manager' });
  });

  afterAll(async () => {
    if (companyIds.length) {
      await db.delete(invitations).where(inArray(invitations.companyId, companyIds));
      await db.delete(memberships).where(inArray(memberships.companyId, companyIds));
      await db.delete(shifts).where(inArray(shifts.companyId, companyIds));
      await db.delete(leaveTypes).where(inArray(leaveTypes.companyId, companyIds));
      await db.delete(companies).where(inArray(companies.id, companyIds));
    }
    const ids = [admin, manager, invitee, stranger].map((p) => p.userId).filter(Boolean);
    if (ids.length) await db.delete(users).where(inArray(users.id, ids));
    await pool.end();
  });

  const invite = (p: Person, body: unknown, company = companyId) =>
    app.request('/api/v1/invitations', {
      method: 'POST',
      headers: { ...json, ...p.auth, [TENANT_HEADER]: company },
      body: JSON.stringify(body),
    });
  const list = async () => {
    const res = await app.request('/api/v1/invitations', {
      headers: { ...admin.auth, [TENANT_HEADER]: companyId },
    });
    expect(res.status).toBe(200);
    return invitationListResponseSchema.parse(await res.json()).items;
  };
  const preview = (token: string) => app.request(`/api/v1/invitations/token/${token}`);
  const accept = (p: Person, token: string) =>
    app.request('/api/v1/invitations/accept', {
      method: 'POST',
      headers: { ...json, ...p.auth },
      body: JSON.stringify({ token }),
    });
  const revoke = (p: Person, id: string, company = companyId) =>
    app.request(`/api/v1/invitations/${id}`, {
      method: 'DELETE',
      headers: { ...p.auth, [TENANT_HEADER]: company },
    });
  const errorCode = async (res: Response) => errorResponseSchema.parse(await res.json()).code;
  let token = '';

  it('lets only admins invite', async () => {
    const res = await invite(manager, { email: invitee.email, role: 'manager' });
    expect(res.status).toBe(403);
  });

  it('refuses workers (they join with a PIN) and people already in the company', async () => {
    expect((await invite(admin, { email: invitee.email, role: 'worker' })).status).toBe(400);
    const res = await invite(admin, { email: manager.email, role: 'admin' });
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe('ALREADY_MEMBER');
  });

  it('creates an invitation and stores only a hash of the link', async () => {
    const first = await invite(admin, { email: invitee.email.toUpperCase(), role: 'manager' });
    expect(first.status).toBe(201);
    const firstToken = createInvitationResponseSchema.parse(await first.json()).token;

    // Inviting again replaces the pending invitation; the old link stops working.
    const res = await invite(admin, { email: invitee.email, role: 'manager' });
    expect(res.status).toBe(201);
    const body = createInvitationResponseSchema.parse(await res.json());
    token = body.token;
    expect(body.invitation).toMatchObject({
      email: invitee.email,
      role: 'manager',
      expired: false,
    });
    expect((await preview(firstToken)).status).toBe(404);

    const rows = await db
      .select({ tokenHash: invitations.tokenHash })
      .from(invitations)
      .where(eq(invitations.companyId, companyId));
    expect(rows.some((r) => r.tokenHash.includes(token))).toBe(false);
    expect((await list()).map((i) => i.email)).toEqual([invitee.email]);
  });

  it('shows the invite page details to anyone with the link', async () => {
    const res = await preview(token);
    expect(res.status).toBe(200);
    expect(invitationPreviewSchema.parse(await res.json())).toMatchObject({
      companyName: `Invite Co ${run}`,
      email: invitee.email,
      role: 'manager',
    });
    expect((await preview(fakeToken)).status).toBe(404);
  });

  it('only the invited email can accept', async () => {
    const res = await accept(stranger, token);
    expect(res.status).toBe(403);
    expect(await errorCode(res)).toBe('INVITATION_EMAIL_MISMATCH');
  });

  it('accepting joins the company, once', async () => {
    const res = await accept(invitee, token);
    expect(res.status).toBe(200);
    expect(acceptInvitationResponseSchema.parse(await res.json())).toEqual({
      companyId,
      role: 'manager',
    });

    const members = await app.request('/api/v1/members', {
      headers: { ...invitee.auth, [TENANT_HEADER]: companyId },
    });
    expect(members.status).toBe(200);
    const { items } = memberListResponseSchema.parse(await members.json());
    expect(items).toContainEqual(
      expect.objectContaining({ email: invitee.email, role: 'manager', status: 'active' }),
    );

    const again = await accept(invitee, token);
    expect(again.status).toBe(410);
    expect(await errorCode(again)).toBe('INVITATION_USED');
    expect(await list()).toEqual([]);
  });

  it('expired links stop working but stay listed for a resend', async () => {
    const res = await invite(admin, { email: `late-${run}@example.test`, role: 'admin' });
    const { token: late, invitation } = createInvitationResponseSchema.parse(await res.json());
    await db
      .update(invitations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invitations.id, invitation.id));

    const res2 = await preview(late);
    expect(res2.status).toBe(410);
    expect(await errorCode(res2)).toBe('INVITATION_EXPIRED');
    expect(await list()).toEqual([expect.objectContaining({ id: invitation.id, expired: true })]);
  });

  it('admins cancel invitations, but not another company’s', async () => {
    const res = await invite(admin, { email: `cancel-${run}@example.test`, role: 'manager' });
    const { token: link, invitation } = createInvitationResponseSchema.parse(await res.json());

    expect((await revoke(stranger, invitation.id, strangerCompanyId)).status).toBe(404);
    expect((await revoke(manager, invitation.id)).status).toBe(403);
    expect((await revoke(admin, invitation.id)).status).toBe(204);
    expect((await revoke(admin, invitation.id)).status).toBe(404);
    expect((await preview(link)).status).toBe(404);
  });
});
