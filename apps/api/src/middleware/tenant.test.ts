import { createRoute, z } from '@hono/zod-openapi';
import {
  companies,
  eq,
  inArray,
  memberships,
  newId,
  projects,
  leaveTypes,
  shifts,
  users,
  withTenant,
} from '@workforce/db';
import { errorResponseSchema, TENANT_HEADER, tenantHeadersSchema } from '@workforce/validators';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../app.ts';
import { createRouter, type TenantEnv } from '../lib/create-router.ts';
import { db, pool } from '../lib/db.ts';
import { authSecurity, requireAuth } from './auth.ts';
import { errorHandler } from './error-handler.ts';
import { requireTenant } from './tenant.ts';

/*
 * A test-only company-scoped module, built the way real modules will be:
 * requireAuth + requireTenant, then the query runs in withTenant (RLS).
 */
const listProjectsRoute = createRoute({
  method: 'get',
  path: '/projects',
  security: authSecurity,
  request: { headers: tenantHeadersSchema },
  responses: {
    200: {
      description: 'Projects of the current company',
      content: {
        'application/json': {
          schema: z.object({ role: z.string(), projectIds: z.array(z.string()) }),
        },
      },
    },
  },
});

const scoped = createRouter<TenantEnv>();
scoped.use('*', requireAuth, requireTenant);
scoped.openapi(listProjectsRoute, async (c) => {
  const { companyId, role } = c.var.tenant;
  const rows = await withTenant(db, companyId, (tx) =>
    tx.select({ id: projects.id }).from(projects),
  );
  return c.json({ role, projectIds: rows.map((r) => r.id) }, 200);
});

const testApp = createRouter();
testApp.route('/t', scoped);
testApp.onError(errorHandler);

describe('requireTenant without a session', () => {
  it('returns 401 before looking at the company header', async () => {
    const res = await testApp.request('/t/projects', {
      headers: { [TENANT_HEADER]: newId() },
    });
    expect(res.status).toBe(401);
    expect(errorResponseSchema.parse(await res.json()).code).toBe('UNAUTHORIZED');
  });

  it('documents the X-Company-Id header for company-scoped routes', () => {
    const doc = scoped.getOpenAPI31Document({
      openapi: '3.1.0',
      info: { title: 't', version: '1' },
    });
    const params = doc.paths?.['/projects']?.get?.parameters as Array<{ name: string; in: string }>;
    expect(params).toContainEqual(expect.objectContaining({ name: 'x-company-id', in: 'header' }));
  });
});

// Integration: needs a migrated database in DATABASE_URL (CI's database job).
describe.skipIf(!process.env.DATABASE_URL)('requireTenant with a database', () => {
  const run = newId().slice(-8);
  const email = `tenant-${run}@example.test`;
  const co = {
    member: newId(), // active admin membership
    other: newId(), // no membership
    disabled: newId(), // membership disabled
    suspended: newId(), // active membership, company suspended
  };
  const projectIds = { member: newId(), other: newId() };
  let userId = '';
  let token = '';

  beforeAll(async () => {
    const signUp = await app.request('/api/v1/auth/sign-up/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ name: 'Tenant Test', email, password: 'correct horse battery' }),
    });
    expect(signUp.status).toBe(200);
    token = signUp.headers.get('set-auth-token') ?? '';
    const [user] = await db.select().from(users).where(eq(users.email, email));
    userId = user!.id;

    // Seed as the system user (no tenant context).
    for (const [key, id] of Object.entries(co)) {
      await db.insert(companies).values({
        id,
        name: `Co ${key}`,
        slug: `co-${key}-${run}`,
        status: key === 'suspended' ? 'suspended' : 'trial',
      });
    }
    await db.insert(memberships).values([
      { companyId: co.member, userId, role: 'admin' },
      { companyId: co.disabled, userId, role: 'manager', status: 'disabled' },
      { companyId: co.suspended, userId, role: 'admin' },
    ]);
    await db.insert(projects).values([
      { id: projectIds.member, companyId: co.member, name: 'Ours' },
      { id: projectIds.other, companyId: co.other, name: 'Theirs' },
    ]);
  });

  afterAll(async () => {
    const ids = Object.values(co);
    await db.delete(projects).where(inArray(projects.companyId, ids));
    await db.delete(memberships).where(inArray(memberships.companyId, ids));
    await db.delete(shifts).where(inArray(shifts.companyId, ids));
    await db.delete(leaveTypes).where(inArray(leaveTypes.companyId, ids));
    await db.delete(companies).where(inArray(companies.id, ids));
    if (userId) await db.delete(users).where(eq(users.id, userId));
    await pool.end();
  });

  const get = (companyId?: string) =>
    testApp.request('/t/projects', {
      headers: {
        Authorization: `Bearer ${token}`,
        ...(companyId === undefined ? {} : { [TENANT_HEADER]: companyId }),
      },
    });

  async function expectError(res: Response, status: number, code: string) {
    expect(res.status).toBe(status);
    expect(errorResponseSchema.parse(await res.json()).code).toBe(code);
  }

  it('requires the X-Company-Id header', async () => {
    await expectError(await get(), 400, 'COMPANY_REQUIRED');
  });

  it('rejects a header that is not a UUID', async () => {
    await expectError(await get('not-a-uuid'), 400, 'VALIDATION_ERROR');
  });

  it("refuses a company the user doesn't belong to", async () => {
    await expectError(await get(co.other), 403, 'FORBIDDEN');
  });

  it('refuses a disabled membership with the same 403', async () => {
    await expectError(await get(co.disabled), 403, 'FORBIDDEN');
  });

  it('refuses a suspended company', async () => {
    await expectError(await get(co.suspended), 403, 'COMPANY_INACTIVE');
  });

  it("runs in the member's company and sees only its rows (RLS)", async () => {
    const res = await get(co.member);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ role: 'admin', projectIds: [projectIds.member] });
  });
});
