import { createHash, randomBytes } from 'node:crypto';
import {
  and,
  eq,
  isNull,
  memberships,
  newId,
  withTenant,
  workerSignInLinks,
  type Tx,
} from '@workforce/db';
import type { WorkerSignInLink, WorkerSignInLinkCreated } from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import type { Tenant } from '../../lib/tenant.ts';

/** 32 raw bytes, base64url: 43 characters, URL-safe. */
export function generateLinkToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  return { token, tokenHash };
}

export function hashLinkToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

type LinkRow = {
  id: string;
  createdAt: Date;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
};

const toMeta = (row: LinkRow | null): WorkerSignInLink =>
  row
    ? {
        hasLink: true,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt?.toISOString() ?? null,
        lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      }
    : { hasLink: false, createdAt: null, expiresAt: null, lastUsedAt: null };

async function activeLinkForMember(tx: Tx, membershipId: string): Promise<LinkRow | null> {
  const [row] = await tx
    .select({
      id: workerSignInLinks.id,
      createdAt: workerSignInLinks.createdAt,
      expiresAt: workerSignInLinks.expiresAt,
      lastUsedAt: workerSignInLinks.lastUsedAt,
    })
    .from(workerSignInLinks)
    .where(
      and(eq(workerSignInLinks.membershipId, membershipId), isNull(workerSignInLinks.revokedAt)),
    );
  return row ?? null;
}

async function assertWorker(tx: Tx, membershipId: string): Promise<void> {
  const [row] = await tx
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.id, membershipId), isNull(memberships.deletedAt)));
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Worker not found');
  if (row.role !== 'worker') {
    throw new ApiError(422, 'NOT_A_WORKER', 'Sign-in links are for workers only.');
  }
}

/** Admin fetches the current sign-in link's metadata (never the token itself). */
export async function getWorkerSignInLink(
  tenant: Tenant,
  membershipId: string,
): Promise<WorkerSignInLink> {
  return withTenant(db, tenant.companyId, async (tx) => {
    await assertWorker(tx, membershipId);
    return toMeta(await activeLinkForMember(tx, membershipId));
  });
}

/**
 * Admin creates a sign-in link, rotating any existing one in the same
 * transaction. The raw token is returned once; only its hash is stored.
 */
export async function createWorkerSignInLink(
  tenant: Tenant,
  membershipId: string,
  createdBy: string,
): Promise<WorkerSignInLinkCreated> {
  const { token, tokenHash } = generateLinkToken();
  return withTenant(db, tenant.companyId, async (tx) => {
    await assertWorker(tx, membershipId);
    // Rotate: revoke any live link for this worker before inserting the new one.
    await tx
      .update(workerSignInLinks)
      .set({ revokedAt: new Date() })
      .where(
        and(eq(workerSignInLinks.membershipId, membershipId), isNull(workerSignInLinks.revokedAt)),
      );
    const [row] = await tx
      .insert(workerSignInLinks)
      .values({
        id: newId(),
        companyId: tenant.companyId,
        membershipId,
        tokenHash,
        createdBy,
      })
      .returning({
        id: workerSignInLinks.id,
        createdAt: workerSignInLinks.createdAt,
        expiresAt: workerSignInLinks.expiresAt,
        lastUsedAt: workerSignInLinks.lastUsedAt,
      });
    return { ...toMeta(row!), token };
  });
}

/** Admin revokes the active link; existing worker sessions keep running. */
export async function revokeWorkerSignInLink(tenant: Tenant, membershipId: string): Promise<void> {
  await withTenant(db, tenant.companyId, async (tx) => {
    await assertWorker(tx, membershipId);
    await tx
      .update(workerSignInLinks)
      .set({ revokedAt: new Date() })
      .where(
        and(eq(workerSignInLinks.membershipId, membershipId), isNull(workerSignInLinks.revokedAt)),
      );
  });
}

/**
 * Public: consume a magic-link token and return the membership it belongs to.
 * Runs as system work on `db` (there's no tenant until the token identifies
 * the company). Marks the row as used so admins see "last used" in the UI.
 */
export async function consumeWorkerSignInLink(
  token: string,
): Promise<{ companyId: string; membershipId: string } | null> {
  const tokenHash = hashLinkToken(token);
  const [row] = await db
    .select({
      id: workerSignInLinks.id,
      companyId: workerSignInLinks.companyId,
      membershipId: workerSignInLinks.membershipId,
      expiresAt: workerSignInLinks.expiresAt,
      revokedAt: workerSignInLinks.revokedAt,
    })
    .from(workerSignInLinks)
    .where(eq(workerSignInLinks.tokenHash, tokenHash));
  if (!row) return null;
  if (row.revokedAt) return null;
  if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return null;
  await db
    .update(workerSignInLinks)
    .set({ lastUsedAt: new Date() })
    .where(eq(workerSignInLinks.id, row.id));
  return { companyId: row.companyId, membershipId: row.membershipId };
}
