import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { geography, id, tenantPolicy } from './_shared.ts';
import { companies } from './companies.ts';
import { projectSites, projects } from './projects.ts';
import { users } from './users.ts';

export const attendanceEventType = pgEnum('attendance_event_type', ['check_in', 'check_out']);

/**
 * Raw check-in/out events: append-only, the source of truth for attendance.
 * Rows are never updated or deleted (tenants have no UPDATE/DELETE grant), so
 * there is no updated_at/deleted_at. Daily summaries are computed by a job.
 */
export const attendanceEvents = pgTable(
  'attendance_events',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    siteId: uuid().references(() => projectSites.id),
    /** Idempotency key generated on the device; retries never create duplicates. */
    clientId: uuid().notNull(),
    type: attendanceEventType().notNull(),
    /** Device time of the check-in (may be up to 48 h before received_at when offline). */
    capturedAt: timestamp({ withTimezone: true }).notNull(),
    receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    location: geography({ type: 'Point' }).notNull(),
    accuracyM: real().notNull(),
    isMocked: boolean().notNull().default(false),
    /** Decided by the server with PostGIS, never by the device. */
    insideFence: boolean().notNull(),
    distanceM: integer(),
    selfieKey: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('attendance_events_company_client_key').on(t.companyId, t.clientId),
    index('attendance_events_company_user_time_idx').on(t.companyId, t.userId, t.capturedAt),
    index('attendance_events_company_project_time_idx').on(t.companyId, t.projectId, t.capturedAt),
    tenantPolicy(t.companyId),
  ],
);

/**
 * Check-ins and check-outs refused because the worker was outside every site fence
 * (plan §6.3: the live board shows who is outside). Kept apart from `attendance_events`
 * so they never count as attendance. Append-only like events (no UPDATE grant).
 */
export const attendanceRefusals = pgTable(
  'attendance_refusals',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    /** The nearest site, which `distanceM` is measured to. */
    siteId: uuid().references(() => projectSites.id),
    /** The device's idempotency key: a resend of the same refused event is stored once. */
    clientId: uuid().notNull(),
    type: attendanceEventType().notNull(),
    capturedAt: timestamp({ withTimezone: true }).notNull(),
    location: geography({ type: 'Point' }).notNull(),
    accuracyM: real().notNull(),
    isMocked: boolean().notNull().default(false),
    distanceM: integer().notNull(),
    allowedM: integer().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('attendance_refusals_company_client_key').on(t.companyId, t.clientId),
    index('attendance_refusals_company_time_idx').on(t.companyId, t.capturedAt),
    tenantPolicy(t.companyId),
  ],
);
