import { sql } from 'drizzle-orm';
import { boolean, pgPolicy, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { currentCompanyId, id, tenantRole, timestamps } from './_shared.ts';

/**
 * A person. Not owned by one company: a user can belong to several companies
 * through memberships. Columns match what Better Auth (step 5) needs.
 */
export const users = pgTable(
  'users',
  {
    id: id(),
    name: text().notNull(),
    email: text().notNull(),
    emailVerified: boolean().notNull().default(false),
    image: text(),
    phone: text(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('users_email_lower_key').on(sql`lower(${t.email})`),
    // Tenants can only see users who are members of the current company.
    // Creating and editing users happens in auth flows, outside a tenant context.
    pgPolicy('tenant_members_read', {
      as: 'permissive',
      for: 'select',
      to: tenantRole,
      using: sql`exists (select 1 from memberships m where m.user_id = ${t.id} and m.company_id = ${currentCompanyId})`,
    }),
  ],
);
