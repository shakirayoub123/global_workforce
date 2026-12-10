import { and, companies, eq, isNull, memberships, withTenant } from '@workforce/db';
import type { MembershipRole } from '@workforce/validators';
import { db } from './db.ts';
import { ApiError, ErrorCode } from './errors.ts';

/** The company a request acts in, and the signed-in user's place in it. */
export type Tenant = {
  companyId: string;
  membershipId: string;
  role: MembershipRole;
};

/** Company statuses that may use the app. Billing (trial expiry) is handled later. */
const usableCompanyStatuses = new Set(['trial', 'active']);

/**
 * Checks that `userId` has an active membership in an active company and returns the tenant.
 * Runs inside `withTenant`, so the lookup itself is limited by Row Level Security.
 * Every "no access" case returns the same 403, so callers can't probe which companies exist.
 */
export async function resolveTenant(userId: string, companyId: string): Promise<Tenant> {
  const row = await withTenant(db, companyId, async (tx) => {
    const [found] = await tx
      .select({
        membershipId: memberships.id,
        role: memberships.role,
        membershipStatus: memberships.status,
        companyStatus: companies.status,
      })
      .from(memberships)
      .innerJoin(companies, eq(companies.id, memberships.companyId))
      .where(
        and(
          eq(memberships.userId, userId),
          isNull(memberships.deletedAt),
          isNull(companies.deletedAt),
        ),
      )
      .limit(1);
    return found;
  });

  if (!row || row.membershipStatus !== 'active') {
    throw new ApiError(403, ErrorCode.FORBIDDEN, "You don't have access to this company");
  }
  if (!usableCompanyStatuses.has(row.companyStatus)) {
    throw new ApiError(403, 'COMPANY_INACTIVE', 'This company account is suspended or cancelled');
  }
  return { companyId, membershipId: row.membershipId, role: row.role };
}
