-- Hand-written migration: things drizzle-kit does not manage.
-- Runs before the schema so tables and RLS policies can use them.

-- PostGIS (also enabled by docker/postgres/init.sql locally; needed on managed Postgres).
CREATE EXTENSION IF NOT EXISTS postgis;
--> statement-breakpoint

-- Role used by every tenant-scoped transaction (withTenant() runs SET LOCAL ROLE).
-- It cannot log in and does not own the tables, so Row Level Security applies to it.
-- Roles are cluster-wide, so create it only if it is missing.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'workforce_tenant') THEN
    CREATE ROLE workforce_tenant NOLOGIN NOINHERIT;
  END IF;
END
$$;
--> statement-breakpoint

-- Allow the migrating/app connection user to switch to the tenant role.
GRANT workforce_tenant TO CURRENT_USER;
--> statement-breakpoint

GRANT USAGE ON SCHEMA public TO workforce_tenant;
--> statement-breakpoint

-- Tables created from now on by this user: tenants may read, insert and update rows
-- (RLS decides which rows). No DELETE: business tables use soft deletes (deleted_at).
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO workforce_tenant;
--> statement-breakpoint

-- The company id set by withTenant() for the current transaction, or NULL when unset.
-- RLS policies compare company_id with this; NULL matches nothing, so no context means no rows.
CREATE OR REPLACE FUNCTION app_current_company_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.company_id', true), '')::uuid $$;
--> statement-breakpoint

GRANT EXECUTE ON FUNCTION app_current_company_id() TO workforce_tenant;
