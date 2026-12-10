import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, tenantPolicy, timestamps } from './_shared.ts';
import { companies } from './companies.ts';
import { users } from './users.ts';

/*
 * Leave (plan §5, §6.4). Amounts are whole half-days ("units"): 1 = half a day,
 * 2 = a full day, so half-days need no fractions anywhere.
 */

/** Kinds of leave a company offers, with the yearly quota each worker gets. */
export const leaveTypes = pgTable(
  'leave_types',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    name: text().notNull(),
    /** Short label, e.g. "CL"; unique among live types. */
    code: text().notNull(),
    /** Half-day units per calendar year; null = no limit (e.g. leave without pay). */
    yearlyQuotaUnits: integer(),
    paid: boolean().notNull().default(true),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('leave_types_company_code_key')
      .on(t.companyId, t.code)
      .where(sql`${t.deletedAt} is null`),
    tenantPolicy(t.companyId),
  ],
);

/**
 * A worker's own quota for one type and year, when an admin sets one (carry-over,
 * joining mid-year). Without a row the type's yearly quota applies. Used and pending
 * days are always counted from `leave_requests`, never stored here.
 */
export const leaveBalances = pgTable(
  'leave_balances',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    leaveTypeId: uuid()
      .notNull()
      .references(() => leaveTypes.id),
    year: smallint().notNull(),
    quotaUnits: integer().notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('leave_balances_company_user_type_year_key').on(
      t.companyId,
      t.userId,
      t.leaveTypeId,
      t.year,
    ),
    tenantPolicy(t.companyId),
  ],
);

export const leaveStatus = pgEnum('leave_status', ['pending', 'approved', 'rejected', 'cancelled']);

/** A request for leave over local dates `from_date`..`to_date` (same year). */
export const leaveRequests = pgTable(
  'leave_requests',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    leaveTypeId: uuid()
      .notNull()
      .references(() => leaveTypes.id),
    fromDate: date().notNull(),
    toDate: date().notNull(),
    halfDay: boolean().notNull().default(false),
    /** Half-day units charged: the range's working days, worked out when asked. */
    units: integer().notNull(),
    reason: text().notNull(),
    status: leaveStatus().notNull().default('pending'),
    /** The worker, or the admin/manager who recorded it for them. */
    requestedBy: uuid()
      .notNull()
      .references(() => users.id),
    decidedBy: uuid().references(() => users.id),
    decidedAt: timestamp({ withTimezone: true }),
    decisionNote: text(),
    ...timestamps,
  },
  (t) => [
    index('leave_requests_company_status_idx').on(t.companyId, t.status),
    index('leave_requests_company_user_from_idx').on(t.companyId, t.userId, t.fromDate),
    tenantPolicy(t.companyId),
  ],
);
