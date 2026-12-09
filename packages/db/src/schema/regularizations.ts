import { sql } from 'drizzle-orm';
import {
  date,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, tenantPolicy, timestamps } from './_shared.ts';
import { companies } from './companies.ts';
import { users } from './users.ts';

export const regularizationStatus = pgEnum('regularization_status', [
  'pending',
  'approved',
  'rejected',
  'cancelled',
]);

/**
 * A request to correct one worker's day (plan §5, §6.4). Events stay append-only: an
 * approved request overrides the day's first check-in and/or last check-out when
 * `attendance_days` is computed.
 */
export const regularizationRequests = pgTable(
  'regularization_requests',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    /** The worker whose day it is. */
    userId: uuid()
      .notNull()
      .references(() => users.id),
    date: date().notNull(),
    checkInAt: timestamp({ withTimezone: true }),
    checkOutAt: timestamp({ withTimezone: true }),
    reason: text().notNull(),
    status: regularizationStatus().notNull().default('pending'),
    /** The worker, or the admin/manager who entered the fix directly. */
    requestedBy: uuid()
      .notNull()
      .references(() => users.id),
    decidedBy: uuid().references(() => users.id),
    decidedAt: timestamp({ withTimezone: true }),
    decisionNote: text(),
    ...timestamps,
  },
  (t) => [
    index('regularization_requests_company_status_idx').on(t.companyId, t.status),
    index('regularization_requests_company_user_date_idx').on(t.companyId, t.userId, t.date),
    // One open request per worker and day.
    uniqueIndex('regularization_requests_one_pending_key')
      .on(t.companyId, t.userId, t.date)
      .where(sql`${t.status} = 'pending' and ${t.deletedAt} is null`),
    tenantPolicy(t.companyId),
  ],
);
