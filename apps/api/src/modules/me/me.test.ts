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
import { errorResponseSchema, meResponseSchema } from '@workforce/validators';
import { afterAll, describe, expect, it } from 'vitest';
import { app } from '../../app.ts';
import { db, pool } from '../../lib/db.ts';

const ORIGIN = 'http://localhost:3000';
const json = { 'Content-Type': 'application/json', Origin: ORIGIN };

describe('GET /api/v1/me without a session', () => {
  it('returns 401 UNAUTHORIZED in the standard error shape', async () => {
    const res = await app.request('/api/v1/me');
    expect(res.status).toBe(401);
    expect(errorResponseSchema.parse(await res.json()).code).toBe('UNAUTHORIZED');
  });

  it('is documented in the OpenAPI spec with cookie and bearer auth', async () => {
    const doc = (await (await app.request('/api/v1/openapi.json')).json()) as {
      paths: Record<string, { get?: { security?: unknown } }>;
      components: { securitySchemes?: Record<string, unknown> };
    };
    expect(doc.paths['/api/v1/me']?.get?.security).toEqual([
      { cookieAuth: [] },
      { bearerAuth: [] },
    ]);
    expect(Object.keys(doc.components.securitySchemes ?? {})).toEqual(
      expect.arrayContaining(['cookieAuth', 'bearerAuth']),
    );
  });
});

// Integration: needs a migrated database in DATABASE_URL (CI's database job).
describe.skipIf(!process.env.DATABASE_URL)('sign-up, sign-in and GET /api/v1/me', () => {
  const run = newId().slice(-8);
  const email = `owner-${run}@example.test`;
  const password = 'correct horse battery staple';
  const companyId = newId();
  let userId = '';

  afterAll(async () => {
    if (userId) {
      await db.delete(memberships).where(eq(memberships.userId, userId));
      // sessions and accounts are removed by ON DELETE CASCADE.
      await db.delete(users).where(eq(users.id, userId));
    }
    await db.delete(shifts).where(inArray(shifts.companyId, [companyId]));
    await db.delete(leaveTypes).where(inArray(leaveTypes.companyId, [companyId]));
    await db.delete(companies).where(inArray(companies.id, [companyId]));
    await pool.end();
  });

  async function signIn(pw: string) {
    return app.request('/api/v1/auth/sign-in/email', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email, password: pw }),
    });
  }

  it('signs up with email and password, then /me works with the cookie', async () => {
    const signUp = await app.request('/api/v1/auth/sign-up/email', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ name: 'Owner', email, password }),
    });
    expect(signUp.status).toBe(200);
    const cookie = signUp.headers.get('set-cookie');
    expect(cookie).toContain('better-auth.session_token=');

    const res = await app.request('/api/v1/me', {
      headers: { Cookie: cookie!.split(';')[0]! },
    });
    expect(res.status).toBe(200);
    const me = meResponseSchema.parse(await res.json());
    expect(me.user.email).toBe(email);
    expect(me.memberships).toEqual([]);
    userId = me.user.id;
  });

  it('signs in and uses the bearer token (mobile), listing memberships', async () => {
    await db
      .insert(companies)
      .values({ id: companyId, name: 'Acme Builders', slug: `acme-${run}` });
    await db.insert(memberships).values({ companyId, userId, role: 'admin' });

    const signInRes = await signIn(password);
    expect(signInRes.status).toBe(200);
    const token = signInRes.headers.get('set-auth-token');
    expect(token).toBeTruthy();

    const res = await app.request('/api/v1/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const me = meResponseSchema.parse(await res.json());
    expect(me.memberships).toEqual([
      {
        companyId,
        companyName: 'Acme Builders',
        companySlug: `acme-${run}`,
        companyTimezone: 'Asia/Kolkata',
        role: 'admin',
        status: 'active',
        employeeCode: null,
      },
    ]);
  });

  it('rejects an unknown bearer token', async () => {
    const res = await app.request('/api/v1/me', {
      headers: { Authorization: 'Bearer not-a-real-token' },
    });
    expect(res.status).toBe(401);
  });

  it('rejects a wrong password with { code, message }', async () => {
    const res = await signIn('wrong password!!');
    expect(res.status).toBe(401);
    const body = errorResponseSchema.parse(await res.json());
    expect(body.code).toBe('INVALID_EMAIL_OR_PASSWORD');
  });

  it('stores a password hash, never the password', async () => {
    const [row] = await db.select().from(users).where(eq(users.id, userId));
    expect(row?.email).toBe(email);
    const result = await pool.query<{ password: string }>(
      'select password from accounts where user_id = $1',
      [userId],
    );
    expect(result.rows[0]?.password).toBeTruthy();
    expect(result.rows[0]?.password).not.toContain(password);
  });

  it('signs out: the token stops working', async () => {
    const token = (await signIn(password)).headers.get('set-auth-token');
    const auth = { Authorization: `Bearer ${token}` };
    expect((await app.request('/api/v1/me', { headers: auth })).status).toBe(200);

    const out = await app.request('/api/v1/auth/sign-out', {
      method: 'POST',
      headers: { ...json, ...auth },
      body: '{}',
    });
    expect(out.status).toBe(200);
    expect((await app.request('/api/v1/me', { headers: auth })).status).toBe(401);
  });
});
