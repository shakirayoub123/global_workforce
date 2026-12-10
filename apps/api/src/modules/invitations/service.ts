import { createHash, randomBytes } from 'node:crypto';
import {
  and,
  companies,
  desc,
  eq,
  invitations,
  isNull,
  memberships,
  sql,
  users,
  withTenant,
  type Tx,
} from '@workforce/db';
import {
  INVITATION_TTL_DAYS,
  type AcceptInvitationResponse,
  type CreateInvitationRequest,
  type Invitation,
  type InvitationPreview,
} from '@workforce/validators';
import type { AuthUser } from '../../lib/auth.ts';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import type { Tenant } from '../../lib/tenant.ts';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const pending = and(
  isNull(invitations.acceptedAt),
  isNull(invitations.revokedAt),
  isNull(invitations.deletedAt),
);

type InvitationRow = {
  id: string;
  email: string;
  role: Invitation['role'] | 'worker';
  invitedByName: string;
  createdAt: Date;
  expiresAt: Date;
};

function toInvitation(row: InvitationRow): Invitation {
  if (row.role === 'worker') throw new Error('Worker invitations are not supported');
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    invitedByName: row.invitedByName,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    expired: row.expiresAt.getTime() <= Date.now(),
  };
}

function selectInvitations(tx: Tx) {
  return tx
    .select({
      id: invitations.id,
      email: invitations.email,
      role: invitations.role,
      invitedByName: users.name,
      createdAt: invitations.createdAt,
      expiresAt: invitations.expiresAt,
    })
    .from(invitations)
    .innerJoin(users, eq(users.id, invitations.invitedBy))
    .$dynamic();
}

/** Someone with this email who is already in the company can't be invited again. */
async function assertNotMember(tx: Tx, email: string) {
  const [existing] = await tx
    .select({ status: memberships.status })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(sql`lower(${users.email}) = ${email}`, isNull(memberships.deletedAt)));
  if (!existing) return;
  if (existing.status === 'disabled') {
    throw new ApiError(
      409,
      'MEMBER_DISABLED',
      'This person is already in the company with their access removed. Restore their access instead.',
    );
  }
  throw new ApiError(409, 'ALREADY_MEMBER', 'This person is already in the company.');
}

/**
 * Admin invites someone by email. Replaces any pending invitation for the same
 * email (so "resend" is just inviting again). The token is returned once; only its hash is kept.
 */
export async function createInvitation(
  tenant: Tenant,
  inviter: AuthUser,
  input: CreateInvitationRequest,
): Promise<{ invitation: Invitation; token: string }> {
  const token = randomBytes(32).toString('base64url');
  const invitation = await withTenant(db, tenant.companyId, async (tx) => {
    await assertNotMember(tx, input.email);
    await tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(and(eq(invitations.email, input.email), pending));
    const [row] = await tx
      .insert(invitations)
      .values({
        companyId: tenant.companyId,
        email: input.email,
        role: input.role,
        tokenHash: hashToken(token),
        invitedBy: inviter.id,
        expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * 86_400_000),
      })
      .returning();
    return toInvitation({ ...row!, invitedByName: inviter.name });
  });
  return { invitation, token };
}

/** Pending invitations (including expired ones, so admins can send a fresh link), newest first. */
export async function listInvitations(tenant: Tenant): Promise<Invitation[]> {
  const rows = await withTenant(db, tenant.companyId, (tx) =>
    selectInvitations(tx).where(pending).orderBy(desc(invitations.createdAt)),
  );
  return rows.map(toInvitation);
}

export async function revokeInvitation(tenant: Tenant, id: string): Promise<void> {
  const revoked = await withTenant(db, tenant.companyId, (tx) =>
    tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(and(eq(invitations.id, id), pending))
      .returning({ id: invitations.id }),
  );
  if (revoked.length === 0) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Invitation not found');
}

// ---------------------------------------------------------------------------
// Using a link. System work on `db`: the person isn't in the company yet, so
// there is no tenant to run in. The random token is what authorises access.

async function findByToken(tx: Tx, token: string, lock: boolean) {
  const query = tx
    .select({
      id: invitations.id,
      companyId: invitations.companyId,
      companyName: companies.name,
      companyStatus: companies.status,
      email: invitations.email,
      role: invitations.role,
      invitedByName: users.name,
      expiresAt: invitations.expiresAt,
      acceptedAt: invitations.acceptedAt,
      revokedAt: invitations.revokedAt,
      deletedAt: invitations.deletedAt,
    })
    .from(invitations)
    .innerJoin(companies, eq(companies.id, invitations.companyId))
    .innerJoin(users, eq(users.id, invitations.invitedBy))
    .where(eq(invitations.tokenHash, hashToken(token)))
    .$dynamic();
  const [row] = await (lock ? query.for('update', { of: invitations }) : query);

  if (!row || row.revokedAt || row.deletedAt || row.role === 'worker') {
    throw new ApiError(
      404,
      ErrorCode.NOT_FOUND,
      "This invitation link isn't valid. Ask your admin for a new one.",
    );
  }
  if (row.acceptedAt) {
    throw new ApiError(410, 'INVITATION_USED', 'This invitation has already been accepted.');
  }
  if (row.expiresAt.getTime() <= Date.now()) {
    throw new ApiError(
      410,
      'INVITATION_EXPIRED',
      'This invitation has expired. Ask your admin for a new one.',
    );
  }
  if (row.companyStatus === 'suspended' || row.companyStatus === 'cancelled') {
    throw new ApiError(403, 'COMPANY_INACTIVE', 'This company is not active.');
  }
  return { ...row, role: row.role };
}

/** What the invite page shows. Anyone with the link may see it. */
export async function previewInvitation(token: string): Promise<InvitationPreview> {
  const row = await db.transaction((tx) => findByToken(tx, token, false));
  return {
    companyName: row.companyName,
    email: row.email,
    role: row.role,
    invitedByName: row.invitedByName,
    expiresAt: row.expiresAt.toISOString(),
  };
}

/** The signed-in user joins the company, if they signed in with the invited email. */
export async function acceptInvitation(
  user: AuthUser,
  token: string,
): Promise<AcceptInvitationResponse> {
  return db.transaction(async (tx) => {
    const invite = await findByToken(tx, token, true);
    if (user.email.toLowerCase() !== invite.email) {
      throw new ApiError(
        403,
        'INVITATION_EMAIL_MISMATCH',
        `This invitation is for ${invite.email}. Sign in with that email to accept it.`,
      );
    }
    const [existing] = await tx
      .select({ status: memberships.status })
      .from(memberships)
      .where(and(eq(memberships.companyId, invite.companyId), eq(memberships.userId, user.id)));
    if (existing?.status === 'disabled') {
      throw new ApiError(
        409,
        'MEMBER_DISABLED',
        'Your access to this company was removed. Ask an admin to restore it.',
      );
    }
    if (existing) {
      throw new ApiError(409, 'ALREADY_MEMBER', 'You are already in this company.');
    }
    await tx
      .insert(memberships)
      .values({ companyId: invite.companyId, userId: user.id, role: invite.role });
    await tx
      .update(invitations)
      .set({ acceptedAt: new Date(), acceptedBy: user.id })
      .where(eq(invitations.id, invite.id));
    return { companyId: invite.companyId, role: invite.role };
  });
}
