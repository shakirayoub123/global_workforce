import { and, asc, eq, isNull, memberships, users, withTenant, type Tx } from '@workforce/db';
import type { Member, UpdateMemberRequest } from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import type { Tenant } from '../../lib/tenant.ts';

const memberColumns = {
  id: memberships.id,
  userId: memberships.userId,
  name: users.name,
  email: users.email,
  role: memberships.role,
  status: memberships.status,
  employeeCode: memberships.employeeCode,
  createdAt: memberships.createdAt,
};

type MemberRow = Omit<Member, 'joinedAt'> & { createdAt: Date };

function toMember({ createdAt, ...row }: MemberRow): Member {
  return { ...row, joinedAt: createdAt.toISOString() };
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
