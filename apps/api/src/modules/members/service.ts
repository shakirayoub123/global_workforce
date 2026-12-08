import { randomBytes } from 'node:crypto';
import {
  and,
  asc,
  eq,
  isNull,
  memberships,
  newId,
  users,
  withTenant,
  workerProfiles,
  type Tx,
} from '@workforce/db';
import {
  WORKER_EMAIL_DOMAIN,
  type CreateWorkerRequest,
  type Member,
  type UpdateMemberRequest,
} from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import { hashPin } from '../../lib/pin.ts';
import type { Tenant } from '../../lib/tenant.ts';

const memberColumns = {
  id: memberships.id,
  userId: memberships.userId,
  name: users.name,
  email: users.email,
  role: memberships.role,
  status: memberships.status,
  employeeCode: memberships.employeeCode,
  pinLockedAt: memberships.pinLockedAt,
  createdAt: memberships.createdAt,
};

type MemberRow = Omit<Member, 'joinedAt' | 'pinLocked'> & {
  createdAt: Date;
  pinLockedAt: Date | null;
};

function toMember({ createdAt, pinLockedAt, ...row }: MemberRow): Member {
  return { ...row, pinLocked: pinLockedAt !== null, joinedAt: createdAt.toISOString() };
}

// RLS limits every query below to the tenant's company (memberships by company_id,
// users to members of that company), so no company filter is needed for safety.
function selectMembers(tx: Tx) {
  return tx
    .select(memberColumns)
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .$dynamic();
}

/** Everyone in the company, admins first, then by name. Small lists until S2 adds paging. */
export async function listMembers(tenant: Tenant): Promise<Member[]> {
  const rows = await withTenant(db, tenant.companyId, (tx) =>
    selectMembers(tx)
      .where(isNull(memberships.deletedAt))
      .orderBy(asc(memberships.role), asc(users.name)),
  );
  return rows.map(toMember);
}

async function findMember(tx: Tx, id: string): Promise<MemberRow> {
  const [row] = await selectMembers(tx).where(
    and(eq(memberships.id, id), isNull(memberships.deletedAt)),
  );
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Member not found');
  return row;
}

export async function getMember(tenant: Tenant, id: string): Promise<Member> {
  return toMember(await withTenant(db, tenant.companyId, (tx) => findMember(tx, id)));
}

/**
 * Admin changes another member's role or status. Nobody can change their own:
 * that also guarantees a company always keeps an active admin (the caller is one).
 */
export async function updateMember(
  tenant: Tenant,
  id: string,
  change: UpdateMemberRequest,
): Promise<Member> {
  if (id === tenant.membershipId) {
    throw new ApiError(
      422,
      'CANNOT_CHANGE_SELF',
      "You can't change your own role or status. Ask another admin.",
    );
  }
  return withTenant(db, tenant.companyId, async (tx) => {
    const current = await findMember(tx, id);
    // Workers sign in with a PIN, everyone else with email: switching between them would
    // leave the person unable to sign in. Add them again with the other kind of login.
    if (change.role && (change.role === 'worker') !== (current.role === 'worker')) {
      throw new ApiError(
        422,
        'ROLE_CHANGE_NOT_ALLOWED',
        current.role === 'worker'
          ? 'Workers sign in with a PIN and can’t become admins or managers. Invite them by email instead.'
          : 'Admins and managers can’t become workers. Add them as a worker with an employee code instead.',
      );
    }
    if (current.status === 'invited' && change.status) {
      throw new ApiError(
        422,
        'MEMBER_INVITED',
        "This person hasn't accepted their invitation yet.",
      );
    }
    await tx
      .update(memberships)
      .set({
        ...(change.role ? { role: change.role } : {}),
        ...(change.status ? { status: change.status } : {}),
      })
      .where(eq(memberships.id, id));
    return toMember(await findMember(tx, id));
  });
}

const isUniqueViolation = (error: unknown) =>
  (error as { cause?: { code?: string } } | null)?.cause?.code === '23505';

/**
 * Admin adds a worker, who signs in with the company code, employee code and PIN.
 * Workers have no email: their user row gets an unusable placeholder address. Creating
 * a user is system work (users aren't company rows), so this runs on `db` for the
 * company the tenant middleware already checked.
 */
export async function createWorker(tenant: Tenant, input: CreateWorkerRequest): Promise<Member> {
  const pinHash = await hashPin(input.pin);
  try {
    const id = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          id: newId(),
          name: input.name,
          email: `worker-${randomBytes(12).toString('hex')}@${WORKER_EMAIL_DOMAIN}`,
        })
        .returning({ id: users.id });
      const [membership] = await tx
        .insert(memberships)
        .values({
          companyId: tenant.companyId,
          userId: user!.id,
          role: 'worker',
          employeeCode: input.employeeCode,
          pinHash,
        })
        .returning({ id: memberships.id });
      // Start the worker's profile with defaults (plan §6.5). Admins fill it
      // in later on the Worker page. Doing it here keeps GET /workers a simple
      // join: every worker has exactly one profile row.
      await tx.insert(workerProfiles).values({
        companyId: tenant.companyId,
        membershipId: membership!.id,
      });
      return membership!.id;
    });
    return getMember(tenant, id);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ApiError(
        409,
        'EMPLOYEE_CODE_TAKEN',
        `Employee code ${input.employeeCode} is already used in this company.`,
      );
    }
    throw error;
  }
}

/** Admin sets a new PIN for a worker; this also unlocks a locked PIN. */
export async function resetWorkerPin(tenant: Tenant, id: string, pin: string): Promise<Member> {
  const pinHash = await hashPin(pin);
  return withTenant(db, tenant.companyId, async (tx) => {
    const current = await findMember(tx, id);
    if (current.role !== 'worker') {
      throw new ApiError(422, 'NOT_A_WORKER', 'Only workers sign in with a PIN.');
    }
    await tx
      .update(memberships)
      .set({ pinHash, pinFailedAttempts: 0, pinLockedAt: null })
      .where(eq(memberships.id, id));
    return toMember(await findMember(tx, id));
  });
}
