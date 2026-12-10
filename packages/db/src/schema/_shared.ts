import { sql, type SQL } from 'drizzle-orm';
import {
  customType,
  pgPolicy,
  pgRole,
  timestamp,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { newId } from '../ids.ts';

/**
 * Database role used for every tenant-scoped request. It is not the table owner,
 * so Row Level Security applies to it. Created in migration 0000 (not by drizzle-kit),
 * because roles are cluster-wide and must survive re-runs.
 */
export const tenantRole = pgRole('workforce_tenant').existing();

/** SQL function (migration 0000) returning the company id set for the current transaction, or NULL. */
export const currentCompanyId = sql`app_current_company_id()`;

/** Primary key: UUIDv7 generated in the app (Postgres 17 has no built-in uuidv7()). */
export const id = () =>
  uuid()
    .primaryKey()
    .$defaultFn(() => newId());

/** created_at / updated_at / deleted_at (soft delete), all timestamptz in UTC. */
export const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  deletedAt: timestamp({ withTimezone: true }),
};

/**
 * Standard tenant policy: rows are visible and writable only when their
 * company_id matches the company set by `withTenant()`.
 */
export function tenantPolicy(companyIdColumn: AnyPgColumn): ReturnType<typeof pgPolicy> {
  const check: SQL = sql`${companyIdColumn} = ${currentCompanyId}`;
  return pgPolicy('tenant_isolation', {
    as: 'permissive',
    for: 'all',
    to: tenantRole,
    using: check,
    withCheck: check,
  });
}

/**
 * PostGIS geography column (SRID 4326, lng/lat).
 * Write as EWKT text, e.g. 'SRID=4326;POINT(72.8777 19.076)'; reads return hex EWKB.
 * Services should use PostGIS functions (ST_DWithin, ST_Distance, ST_AsGeoJSON) in SQL.
 */
export const geography = customType<{
  data: string;
  driverData: string;
  config: { type: 'Point' | 'Polygon' };
  configRequired: true;
}>({
  dataType(config) {
    return `geography(${config?.type ?? 'Geometry'}, 4326)`;
  },
});
