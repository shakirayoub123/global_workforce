import { sql } from 'drizzle-orm';
import { index, pgTable, timestamp, uniqueIndex, uuid, text } from 'drizzle-orm/pg-core';
import { id, tenantPolicy, timestamps } from './_shared.ts';
import { companies } from './companies.ts';
import { memberships } from './memberships.ts';
import { users } from './users.ts';

/**
 * Admin-generated magic link for a worker. The URL `/worker?wl=<token>` opens
 * the worker home in any browser without a PIN — handy for sharing by WhatsApp
 * and for admins who want both an admin session and a worker session in the
 * same browser (the consume endpoint sets `wf_worker`, not the Better Auth
 * cookie, so the admin stays signed in).
 *
 * Only the SHA-256 hash is stored, so a DB leak doesn't yield working links.
 * One active (non-revoked) link per worker: regeneration revokes the previous
 * link in the same transaction.
 */
export const workerSignInLinks = pgTable(
  'worker_sign_in_links',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    tokenHash: text().notNull().unique(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    /** Null = no expiry. Null is fine until S6's billing cycle ties it to a trial. */
    expiresAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    lastUsedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('worker_sign_in_links_company_idx').on(t.companyId, t.membershipId),
    // At most one active link per membership. Regenerate = revoke then insert
    // in one transaction; the revoked row stays for audit.
    uniqueIndex('worker_sign_in_links_active_member_key')
      .on(t.membershipId)
      .where(sql`revoked_at is null`),
    tenantPolicy(t.companyId),
  ],
);
