import { index, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './_shared.ts';
import { users } from './users.ts';

/*
 * Better Auth tables (sessions, accounts, verifications). Column names follow
 * Better Auth's core schema. They are system tables, not business tables:
 * no company_id, and only the auth flows (running as the connection user) touch them.
 * RLS is enabled with no policy, and migration 0004 revokes every privilege
 * from workforce_tenant, so tenant code can never read them.
 * Better Auth deletes expired sessions and used verifications itself (hard deletes).
 */

const { createdAt, updatedAt } = timestamps;

/** A signed-in session. The token is sent as a cookie (web) or bearer token (mobile). */
export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ipAddress: text(),
    userAgent: text(),
    createdAt,
    updatedAt,
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
).enableRLS();

/** A login method for a user. Email + password is provider "credential" with a password hash. */
export const accounts = pgTable(
  'accounts',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accountId: text().notNull(),
    providerId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    /** Password hash (scrypt, by Better Auth). Never the password itself. */
    password: text(),
    createdAt,
    updatedAt,
  },
  (t) => [
    unique('accounts_provider_account_key').on(t.providerId, t.accountId),
    index('accounts_user_idx').on(t.userId),
  ],
).enableRLS();

/** Short-lived values such as email verification and password reset tokens. */
export const verifications = pgTable(
  'verifications',
  {
    id: id(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt,
    updatedAt,
  },
  (t) => [index('verifications_identifier_idx').on(t.identifier)],
).enableRLS();
