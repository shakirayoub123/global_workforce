import { index, pgEnum, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { id, tenantPolicy, timestamps } from './_shared.ts';
import { companies } from './companies.ts';
import { users } from './users.ts';

export const membershipRole = pgEnum('membership_role', ['admin', 'manager', 'worker']);
export const membershipStatus = pgEnum('membership_status', ['invited', 'active', 'disabled']);

/** A user's role in one company. Workers log in with employee code + PIN. */
export const memberships = pgTable(
  'memberships',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    role: membershipRole().notNull(),
    status: membershipStatus().notNull().default('active'),
    /** Worker login code, unique within the company. */
    employeeCode: text(),
    /** argon2 hash of the worker PIN (never the PIN itself). */
    pinHash: text(),
    ...timestamps,
  },
  (t) => [
    unique('memberships_company_user_key').on(t.companyId, t.userId),
    unique('memberships_company_employee_code_key').on(t.companyId, t.employeeCode),
    index('memberships_user_idx').on(t.userId),
    tenantPolicy(t.companyId),
  ],
);
