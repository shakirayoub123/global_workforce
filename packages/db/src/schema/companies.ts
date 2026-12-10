import { sql } from 'drizzle-orm';
import { pgEnum, pgPolicy, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { currentCompanyId, id, tenantRole, timestamps } from './_shared.ts';

export const companyStatus = pgEnum('company_status', [
  'trial',
  'active',
  'suspended',
  'cancelled',
]);

/** A tenant. Every business row belongs to one company via company_id. */
export const companies = pgTable(
  'companies',
  {
    id: id(),
    name: text().notNull(),
    slug: text().notNull().unique(),
    /** IANA time zone used for shifts, lateness and payroll. */
    timezone: text().notNull().default('Asia/Kolkata'),
    /** ISO 4217 code. Money is stored as integer minor units (paise). */
    currency: text().notNull().default('INR'),
    status: companyStatus().notNull().default('trial'),
    trialEndsAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    // A tenant can read and update only its own company row.
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: tenantRole,
      using: sql`${t.id} = ${currentCompanyId}`,
      withCheck: sql`${t.id} = ${currentCompanyId}`,
    }),
  ],
);
