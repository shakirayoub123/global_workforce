import {
  boolean,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, tenantPolicy, timestamps } from './_shared.ts';
import { shifts } from './calendar.ts';
import { companies } from './companies.ts';
import { leaveTypes } from './leave.ts';
import { users } from './users.ts';

export const dayStatus = pgEnum('day_status', [
  'present',
  'late',
  'half_day',
  'absent',
  'weekly_off',
  'holiday',
  'leave',
]);

export const dayType = pgEnum('day_type', ['working', 'weekly_off', 'holiday']);

/**
 * One worker's result for one local calendar day (plan §5), derived from
 * `attendance_events`, their shift and the holiday calendar. Never edited by hand:
 * recomputed (upserted) whenever its inputs change. A regularisation (S4.3) changes
 * the inputs, not this row.
 */
export const attendanceDays = pgTable(
  'attendance_days',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    date: date().notNull(),
    dayType: dayType().notNull(),
    status: dayStatus().notNull(),
    /** The shift that applied (the worker's, else the company default) when computed. */
    shiftId: uuid().references(() => shifts.id),
    firstIn: timestamp({ withTimezone: true }),
    lastOut: timestamp({ withTimezone: true }),
    workedMinutes: integer().notNull().default(0),
    lateMinutes: integer().notNull().default(0),
    overtimeMinutes: integer().notNull().default(0),
    missingCheckOut: boolean().notNull().default(false),
    /** An approved regularisation set this day's times. */
    regularized: boolean().notNull().default(false),
    /** Approved leave on this working day (S4.4); with `leaveHalfDay` for half a day. */
    leaveTypeId: uuid().references(() => leaveTypes.id),
    leaveHalfDay: boolean().notNull().default(false),
    computedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    unique('attendance_days_company_user_date_key').on(t.companyId, t.userId, t.date),
    index('attendance_days_company_date_idx').on(t.companyId, t.date),
    tenantPolicy(t.companyId),
  ],
);
