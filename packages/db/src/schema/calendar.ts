import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  pgTable,
  smallint,
  text,
  time,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, tenantPolicy, timestamps } from './_shared.ts';
import { companies } from './companies.ts';

/**
 * Working hours (plan §5): start/end in the company's local time, grace minutes for
 * lateness, the half-day threshold and weekly off days. One default per company is used
 * for workers without a shift of their own (`worker_profiles.shift_id`).
 */
export const shifts = pgTable(
  'shifts',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    name: text().notNull(),
    /** Local wall-clock time; the company's time zone applies. Same-day only (end > start). */
    startTime: time().notNull(),
    endTime: time().notNull(),
    graceMinutes: integer().notNull().default(10),
    halfDayMinutes: integer().notNull().default(240),
    /** ISO weekdays with no work expected: 1 = Monday … 7 = Sunday. */
    weeklyOff: smallint()
      .array()
      .notNull()
      .default(sql`'{7}'::smallint[]`),
    isDefault: boolean().notNull().default(false),
    ...timestamps,
  },
  (t) => [
    index('shifts_company_idx').on(t.companyId),
    uniqueIndex('shifts_company_default_key')
      .on(t.companyId)
      .where(sql`${t.isDefault} and ${t.deletedAt} is null`),
    tenantPolicy(t.companyId),
  ],
);

/** Company holiday calendar (plan §6.4): no attendance expected, nobody is absent. */
export const holidays = pgTable(
  'holidays',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    date: date().notNull(),
    name: text().notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('holidays_company_date_key')
      .on(t.companyId, t.date)
      .where(sql`${t.deletedAt} is null`),
    tenantPolicy(t.companyId),
  ],
);
