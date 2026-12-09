import { sql } from 'drizzle-orm';
import { bigint, date, index, pgEnum, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { id, tenantPolicy, timestamps } from './_shared.ts';
import { shifts } from './calendar.ts';
import { companies } from './companies.ts';
import { memberships } from './memberships.ts';

/** Daily-wage or monthly-salaried. Payroll uses this to compute pay (plan §6.7). */
export const workerPayType = pgEnum('worker_pay_type', ['daily', 'monthly']);

/**
 * Extra fields for a worker membership (plan §5, §6.5). One row per worker
 * membership; staff memberships have none. Bank details and skills come in
 * later S2 steps; documents (KYC) are their own table.
 */
export const workerProfiles = pgTable(
  'worker_profiles',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    membershipId: uuid()
      .notNull()
      .unique()
      .references(() => memberships.id),
    /** Local phone number as the admin entered it; validated in the API. */
    phone: text(),
    dateOfBirth: date(),
    address: text(),
    payType: workerPayType().notNull().default('daily'),
    /** Pay rate in minor units (paise for INR). Daily rate or monthly salary. */
    rateMinor: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    emergencyContactName: text(),
    emergencyContactPhone: text(),
    /** Null: the company's default shift applies. */
    shiftId: uuid().references(() => shifts.id),
    ...timestamps,
  },
  (t) => [index('worker_profiles_company_idx').on(t.companyId), tenantPolicy(t.companyId)],
);
