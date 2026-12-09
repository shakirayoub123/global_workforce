import { sql } from 'drizzle-orm';
import { index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { id, tenantPolicy, timestamps } from './_shared.ts';
import { companies } from './companies.ts';
import { membershipRole } from './memberships.ts';
import { users } from './users.ts';

/**
 * An invitation to join a company by email. The link carries a random token;
 * only its SHA-256 hash is stored. Pending = not accepted, not revoked (expiry is checked on use).
 */
export const invitations = pgTable(
  'invitations',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    /** Lower-cased. The person must sign in with this email to accept. */
    email: text().notNull(),
    role: membershipRole().notNull(),
    tokenHash: text().notNull().unique(),
    invitedBy: uuid()
      .notNull()
      .references(() => users.id),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    acceptedAt: timestamp({ withTimezone: true }),
    acceptedBy: uuid().references(() => users.id),
    revokedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('invitations_company_idx').on(t.companyId, t.createdAt),
    // At most one pending invitation per email in a company.
    uniqueIndex('invitations_company_email_pending_key')
      .on(t.companyId, t.email)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null and ${t.deletedAt} is null`),
    tenantPolicy(t.companyId),
  ],
);
