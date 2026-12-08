import { sql } from 'drizzle-orm';
import { check, date, index, integer, pgEnum, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { geography, id, tenantPolicy, timestamps } from './_shared.ts';
import { companies } from './companies.ts';

export const projectType = pgEnum('project_type', ['regular', 'gps']);
export const projectStatus = pgEnum('project_status', [
  'planned',
  'active',
  'on_hold',
  'completed',
  'cancelled',
]);

export const projects = pgTable(
  'projects',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    name: text().notNull(),
    code: text(),
    description: text(),
    /** Hex colour like `#63A112`, shown as a tag in lists. */
    color: text(),
    type: projectType().notNull().default('regular'),
    status: projectStatus().notNull().default('active'),
    startDate: date(),
    endDate: date(),
    ...timestamps,
  },
  (t) => [
    index('projects_company_status_idx').on(t.companyId, t.status),
    tenantPolicy(t.companyId),
  ],
);

/**
 * A place where workers check in. The fence is either a polygon (geofence)
 * or a circle (center + radius_m).
 */
export const projectSites = pgTable(
  'project_sites',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    name: text().notNull(),
    address: text(),
    geofence: geography({ type: 'Polygon' }),
    center: geography({ type: 'Point' }),
    radiusM: integer(),
    ...timestamps,
  },
  (t) => [
    check(
      'project_sites_fence_check',
      sql`${t.geofence} is not null or (${t.center} is not null and ${t.radiusM} > 0)`,
    ),
    index('project_sites_company_project_idx').on(t.companyId, t.projectId),
    index('project_sites_geofence_gist').using('gist', t.geofence),
    index('project_sites_center_gist').using('gist', t.center),
    tenantPolicy(t.companyId),
  ],
);
