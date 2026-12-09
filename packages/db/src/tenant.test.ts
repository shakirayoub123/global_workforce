// Integration tests: need a migrated Postgres + PostGIS database in DATABASE_URL.
// Skipped when DATABASE_URL is not set (e.g. a laptop without Docker); CI runs them.
import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from './client.ts';
import { newId } from './ids.ts';
import {
  accounts,
  attendanceEvents,
  companies,
  memberships,
  projectSites,
  projects,
  sessions,
  users,
  verifications,
} from './schema/index.ts';
import { withTenant } from './tenant.ts';

const url = process.env.DATABASE_URL;

/** Drizzle wraps driver errors; the Postgres error is in `cause`. 42501 = insufficient_privilege (also used for RLS violations). */
const insufficientPrivilege = { cause: expect.objectContaining({ code: '42501' }) };

describe.skipIf(!url)('tenant isolation (Row Level Security)', () => {
  let db: Db;
  let close: () => Promise<void>;

  const run = newId().slice(-8);
  const a = { company: newId(), user: newId(), project: newId(), site: newId(), event: newId() };
  const b = { company: newId(), user: newId(), project: newId(), site: newId(), event: newId() };

  beforeAll(async () => {
    const conn = createDb(url!, { max: 2 });
    db = conn.db;
    close = () => conn.pool.end();

    // Seed two companies as the system user (no tenant context).
    for (const [t, name] of [
      [a, 'A'],
      [b, 'B'],
    ] as const) {
      await db
        .insert(companies)
        .values({ id: t.company, name: `Co ${name}`, slug: `co-${name}-${run}` });
      await db
        .insert(users)
        .values({ id: t.user, name: `User ${name}`, email: `user-${name}-${run}@example.test` });
      await db
        .insert(memberships)
        .values({ companyId: t.company, userId: t.user, role: 'worker', employeeCode: 'W001' });
      await db
        .insert(projects)
        .values({ id: t.project, companyId: t.company, name: `Project ${name}` });
      await db.insert(projectSites).values({
        id: t.site,
        companyId: t.company,
        projectId: t.project,
        name: `Site ${name}`,
        center: 'SRID=4326;POINT(72.8777 19.076)',
        radiusM: 100,
      });
      await db.insert(attendanceEvents).values({
        id: t.event,
        companyId: t.company,
        userId: t.user,
        projectId: t.project,
        siteId: t.site,
        clientId: newId(),
        type: 'check_in',
        capturedAt: new Date(),
        location: 'SRID=4326;POINT(72.878 19.0761)',
        accuracyM: 8,
        insideFence: true,
        distanceM: 30,
      });
    }
  });

  afterAll(async () => {
    if (!db) return;
    const ids = [a, b];
    await db.delete(attendanceEvents).where(
      inArray(
        attendanceEvents.id,
        ids.map((t) => t.event),
      ),
    );
    await db.delete(projectSites).where(
      inArray(
        projectSites.id,
        ids.map((t) => t.site),
      ),
    );
    await db.delete(projects).where(
      inArray(
        projects.id,
        ids.map((t) => t.project),
      ),
    );
    await db.delete(memberships).where(
      inArray(
        memberships.companyId,
        ids.map((t) => t.company),
      ),
    );
    await db.delete(users).where(
      inArray(
        users.id,
        ids.map((t) => t.user),
      ),
    );
    await db.delete(companies).where(
      inArray(
        companies.id,
        ids.map((t) => t.company),
      ),
    );
    await close();
  });

  it('shows only the current company in every table', async () => {
    await withTenant(db, a.company, async (tx) => {
      const ours = { company: [a.company], other: [b.company] };
      const all = [...ours.company, ...ours.other];

      expect(
        (await tx.select().from(companies).where(inArray(companies.id, all))).map((r) => r.id),
      ).toEqual(ours.company);
      expect(
        (await tx.select().from(memberships).where(inArray(memberships.companyId, all))).map(
          (r) => r.companyId,
        ),
      ).toEqual(ours.company);
      expect(
        (await tx.select().from(projects).where(inArray(projects.companyId, all))).map((r) => r.id),
      ).toEqual([a.project]);
      expect(
        (await tx.select().from(projectSites).where(inArray(projectSites.companyId, all))).map(
          (r) => r.id,
        ),
      ).toEqual([a.site]);
      expect(
        (
          await tx.select().from(attendanceEvents).where(inArray(attendanceEvents.companyId, all))
        ).map((r) => r.id),
      ).toEqual([a.event]);
      expect(
        (
          await tx
            .select()
            .from(users)
            .where(inArray(users.id, [a.user, b.user]))
        ).map((r) => r.id),
      ).toEqual([a.user]);
    });
  });

  it('hides everything when no company is set', async () => {
    const rows = await db.transaction(async (tx) => {
      await tx.execute(sql`set local role workforce_tenant`);
      return tx
        .select()
        .from(projects)
        .where(inArray(projects.id, [a.project, b.project]));
    });
    expect(rows).toEqual([]);
  });

  it('refuses to insert rows into another company', async () => {
    await expect(
      withTenant(db, a.company, (tx) =>
        tx.insert(projects).values({ companyId: b.company, name: 'Sneaky' }),
      ),
    ).rejects.toMatchObject(insufficientPrivilege);
  });

  it("can't update another company's rows", async () => {
    const updated = await withTenant(db, a.company, (tx) =>
      tx.update(projects).set({ name: 'Hacked' }).where(eq(projects.id, b.project)).returning(),
    );
    expect(updated).toEqual([]);
    const [row] = await db.select().from(projects).where(eq(projects.id, b.project));
    expect(row?.name).toBe('Project B');
  });

  it('can create and update rows in its own company', async () => {
    const id = newId();
    await withTenant(db, a.company, async (tx) => {
      await tx.insert(projects).values({ id, companyId: a.company, name: 'New' });
      await tx.update(projects).set({ name: 'Renamed' }).where(eq(projects.id, id));
    });
    const [row] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), eq(projects.companyId, a.company)));
    expect(row?.name).toBe('Renamed');
    await db.delete(projects).where(eq(projects.id, id));
  });

  it('keeps attendance events append-only and nothing deletable', async () => {
    await expect(
      withTenant(db, a.company, (tx) =>
        tx
          .update(attendanceEvents)
          .set({ insideFence: false })
          .where(eq(attendanceEvents.id, a.event)),
      ),
    ).rejects.toMatchObject(insufficientPrivilege);
    await expect(
      withTenant(db, a.company, (tx) => tx.delete(projects).where(eq(projects.id, a.project))),
    ).rejects.toMatchObject(insufficientPrivilege);
  });

  it('stores geography and measures distance in metres', async () => {
    const [row] = await withTenant(db, a.company, (tx) =>
      tx.execute<{ meters: number }>(sql`
        select st_distance(e.location, s.center)::float as meters
        from attendance_events e join project_sites s on s.id = e.site_id
        where e.id = ${a.event}`),
    ).then((r) => r.rows);
    expect(row?.meters).toBeGreaterThan(5);
    expect(row?.meters).toBeLessThan(100);
  });

  it('has RLS enabled on every table in the public schema', async () => {
    const result = await db.execute<{ table: string }>(sql`
      select c.relname as table
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
        and c.relname not in ('spatial_ref_sys', '__drizzle_migrations')`);
    expect(result.rows.map((r) => r.table)).toEqual([]);
  });

  it('keeps auth tables (sessions, password hashes, tokens) out of tenant reach', async () => {
    for (const table of [sessions, accounts, verifications]) {
      await expect(
        withTenant(db, a.company, (tx) => tx.select().from(table).limit(1)),
      ).rejects.toMatchObject(insufficientPrivilege);
    }
  });

  it('rejects a companyId that is not a UUID', async () => {
    await expect(withTenant(db, "x'; drop table users; --", async () => 1)).rejects.toThrow(
      /must be a UUID/,
    );
  });
});
