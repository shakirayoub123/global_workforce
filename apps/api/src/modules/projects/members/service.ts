import {
  and,
  asc,
  eq,
  isNull,
  memberships,
  projectMembers,
  projects,
  users,
  withTenant,
  type Tx,
} from '@workforce/db';
import type { ProjectMember } from '@workforce/validators';
import { db } from '../../../lib/db.ts';
import { ApiError, ErrorCode } from '../../../lib/errors.ts';
import type { Tenant } from '../../../lib/tenant.ts';

const memberColumns = {
  id: projectMembers.id,
  membershipId: projectMembers.membershipId,
  name: users.name,
  role: memberships.role,
  employeeCode: memberships.employeeCode,
  assignedAt: projectMembers.assignedAt,
};

type Row = {
  id: string;
  membershipId: string;
  name: string;
  role: 'admin' | 'manager' | 'worker';
  employeeCode: string | null;
  assignedAt: Date;
};

const toMember = (row: Row): ProjectMember => ({
  ...row,
  assignedAt: row.assignedAt.toISOString(),
});

function selectAssignments(tx: Tx) {
  return tx
    .select(memberColumns)
    .from(projectMembers)
    .innerJoin(memberships, eq(memberships.id, projectMembers.membershipId))
    .innerJoin(users, eq(users.id, memberships.userId))
    .$dynamic();
}

/** 404 if the project doesn't exist in this tenant (RLS makes this a trivial filter). */
async function assertProjectExists(tx: Tx, projectId: string) {
  const [row] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)));
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Project not found');
}

export async function listProjectMembers(
  tenant: Tenant,
  projectId: string,
): Promise<ProjectMember[]> {
  const rows = await withTenant(db, tenant.companyId, async (tx) => {
    await assertProjectExists(tx, projectId);
    return selectAssignments(tx)
      .where(eq(projectMembers.projectId, projectId))
      .orderBy(asc(memberships.role), asc(users.name));
  });
  return rows.map(toMember);
}

const isUniqueViolation = (error: unknown) =>
  (error as { cause?: { code?: string } } | null)?.cause?.code === '23505';

export async function addProjectMember(
  tenant: Tenant,
  projectId: string,
  actingUserId: string,
  membershipId: string,
): Promise<ProjectMember> {
  return withTenant(db, tenant.companyId, async (tx) => {
    await assertProjectExists(tx, projectId);
    // Confirm the membership belongs to the same company and isn't disabled.
    const [m] = await tx
      .select({ id: memberships.id, status: memberships.status })
      .from(memberships)
      .where(and(eq(memberships.id, membershipId), isNull(memberships.deletedAt)));
    if (!m) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Member not found');
    if (m.status === 'disabled') {
      throw new ApiError(422, 'MEMBER_DISABLED', "This person's access has been removed.");
    }

    let assignmentId: string;
    try {
      const [inserted] = await tx
        .insert(projectMembers)
        .values({
          companyId: tenant.companyId,
          projectId,
          membershipId,
          assignedBy: actingUserId,
        })
        .returning({ id: projectMembers.id });
      assignmentId = inserted!.id;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(409, 'ALREADY_ASSIGNED', 'This person is already on the project.');
      }
      throw error;
    }

    const [row] = await selectAssignments(tx).where(eq(projectMembers.id, assignmentId));
    return toMember(row!);
  });
}

export async function removeProjectMember(
  tenant: Tenant,
  projectId: string,
  membershipId: string,
): Promise<void> {
  await withTenant(db, tenant.companyId, async (tx) => {
    await assertProjectExists(tx, projectId);
    const result = await tx
      .delete(projectMembers)
      .where(
        and(eq(projectMembers.projectId, projectId), eq(projectMembers.membershipId, membershipId)),
      )
      .returning({ id: projectMembers.id });
    if (result.length === 0) {
      throw new ApiError(404, ErrorCode.NOT_FOUND, 'Not on this project');
    }
  });
}
