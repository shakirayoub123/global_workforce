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
  meResponseSchema,
} from '@workforce/validators';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../app.ts';
import { db, pool } from '../../lib/db.ts';
import { slugify } from './service.ts';

const json = { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' };

describe('slugify', () => {
  it('makes URL-safe company codes', () => {
    expect(slugify('Acme Builders Pvt. Ltd.')).toBe('acme-builders-pvt-ltd');
    expect(slugify('  Śrī Constructions & Co ')).toBe('sri-constructions-co');
    expect(slugify('!!!')).toBe('company');
    expect(slugify('a'.repeat(60)).length).toBeLessThanOrEqual(40);
  });
});

describe('POST /api/v1/companies without a session', () => {
  it('returns 401', async () => {
    const res = await app.request('/api/v1/companies', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ name: 'Acme' }),
    });
    expect(res.status).toBe(401);
  });
});

// Integration: needs a migrated database in DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)('POST /api/v1/companies', () => {
  const run = newId().slice(-8);
  const email = `founder-${run}@example.test`;
  const name = `Test Builders ${run}`;
  let auth: Record<string, string> = {};
  let userId = '';
  const created: string[] = [];

  beforeAll(async () => {
    const res = await app.request('/api/v1/auth/sign-up/email', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ name: 'Founder', email, password: 'correct horse battery' }),
    });
    expect(res.status).toBe(200);
    auth = { Authorization: `Bearer ${res.headers.get('set-auth-token')}` };
    const [user] = await db.select().from(users).where(eq(users.email, email));
    userId = user!.id;
  });

  afterAll(async () => {
    if (created.length) {
      await db.delete(memberships).where(inArray(memberships.companyId, created));
      await db.delete(shifts).where(inArray(shifts.companyId, created));
      await db.delete(leaveTypes).where(inArray(leaveTypes.companyId, created));
      await db.delete(companies).where(inArray(companies.id, created));
    }
    if (userId) await db.delete(users).where(eq(users.id, userId));
    await pool.end();
  });

  const create = (body: unknown) =>
    app.request('/api/v1/companies', {
      method: 'POST',
      headers: { ...json, ...auth },
      body: JSON.stringify(body),
    });

  it('creates a trial company with the user as admin', async () => {
    const res = await create({ name: `  ${name}  `, timezone: 'Asia/Dubai' });
    expect(res.status).toBe(201);
    const body = createCompanyResponseSchema.parse(await res.json());
    created.push(body.company.id);

    expect(body.company).toMatchObject({
      name,
      slug: slugify(name),
      timezone: 'Asia/Dubai',
      currency: 'INR',
      status: 'trial',
    });
    const trialDays = (Date.parse(body.company.trialEndsAt!) - Date.now()) / 86_400_000;
    expect(trialDays).toBeGreaterThan(13.9);
    expect(trialDays).toBeLessThanOrEqual(14);
    expect(body.membership.role).toBe('admin');

    const me = meResponseSchema.parse(
      await (await app.request('/api/v1/me', { headers: auth })).json(),
    );
    expect(me.memberships).toContainEqual(
      expect.objectContaining({ companyId: body.company.id, role: 'admin', status: 'active' }),
    );
  });

  it('defaults the time zone and gives a duplicate name its own slug', async () => {
    const res = await create({ name });
    expect(res.status).toBe(201);
    const body = createCompanyResponseSchema.parse(await res.json());
    created.push(body.company.id);
    expect(body.company.timezone).toBe('Asia/Kolkata');
    expect(body.company.slug).toBe(`${slugify(name)}-2`);
  });

  it('rejects a short name and an unknown time zone', async () => {
    for (const bad of [{ name: 'A' }, { name: 'Valid Name', timezone: 'Mars/Olympus' }]) {
      const res = await create(bad);
      expect(res.status).toBe(400);
      expect(errorResponseSchema.parse(await res.json()).code).toBe('VALIDATION_ERROR');
    }
  });
});
