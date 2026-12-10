import { and, asc, companies, eq, isNull, memberships } from '@workforce/db';
import type { MeResponse } from '@workforce/validators';
import type { AuthUser } from '../../lib/auth.ts';
import { db } from '../../lib/db.ts';

/** The signed-in user and every company they belong to. */
export async function getMe(user: AuthUser): Promise<MeResponse> {
  // System query on `db` (no tenant context): it spans all of the user's companies,
  // and is limited to the signed-in user's own memberships.
  const rows = await db
    .select({
      id: memberships.id,
      companyId: companies.id,
      companyName: companies.name,
      companySlug: companies.slug,
      companyTimezone: companies.timezone,
      role: memberships.role,
      status: memberships.status,
      employeeCode: memberships.employeeCode,
    })
    .from(memberships)
    .innerJoin(companies, eq(companies.id, memberships.companyId))
    .where(
      and(
        eq(memberships.userId, user.id),
        isNull(memberships.deletedAt),
        isNull(companies.deletedAt),
      ),
    )
    .orderBy(asc(companies.name));

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      image: user.image ?? null,
    },
    memberships: rows,
  };
}
