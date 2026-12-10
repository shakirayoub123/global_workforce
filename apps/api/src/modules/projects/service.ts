import { and, asc, eq, isNull, projects, withTenant, type Tx } from '@workforce/db';
import type { CreateProjectRequest, Project, UpdateProjectRequest } from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import type { Tenant } from '../../lib/tenant.ts';
import { NO_TASKS, projectRollUp, type ProjectRolled } from '../tasks/progress.ts';
import { projectProgress, taskNodes } from '../tasks/service.ts';

const projectColumns = {
  id: projects.id,
  name: projects.name,
  code: projects.code,
  description: projects.description,
  color: projects.color,
  type: projects.type,
  status: projects.status,
  startDate: projects.startDate,
  endDate: projects.endDate,
  createdAt: projects.createdAt,
};

type ProjectRow = {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  color: string | null;
  type: 'regular' | 'gps';
  status: 'planned' | 'active' | 'on_hold' | 'completed' | 'cancelled';
  startDate: string | null;
  endDate: string | null;
  createdAt: Date;
};

function toProject(row: ProjectRow, rolled: ProjectRolled = NO_TASKS): Project {
  return {
    ...rolled,
    id: row.id,
    name: row.name,
    code: row.code,
    description: row.description,
    color: row.color,
    type: row.type,
    status: row.status,
    startDate: row.startDate,
    endDate: row.endDate,
    createdAt: row.createdAt.toISOString(),
  };
}

function selectProjects(tx: Tx) {
  return tx.select(projectColumns).from(projects).$dynamic();
}

/** Every project in the current company, with task progress. Small lists until paging is needed. */
export async function listProjects(tenant: Tenant): Promise<Project[]> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const rows = await selectProjects(tx)
      .where(isNull(projects.deletedAt))
      .orderBy(asc(projects.name));
    const progress = await projectProgress(tx);
    return rows.map((r) => toProject(r, progress.get(r.id)));
  });
}

async function withProgress(tx: Tx, row: ProjectRow): Promise<Project> {
  return toProject(row, projectRollUp(await taskNodes(tx, [row.id])).get(row.id));
}

async function findProject(tx: Tx, id: string): Promise<ProjectRow> {
  const [row] = await selectProjects(tx).where(
    and(eq(projects.id, id), isNull(projects.deletedAt)),
  );
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Project not found');
  return row;
}

export async function getProject(tenant: Tenant, id: string): Promise<Project> {
  return withTenant(db, tenant.companyId, async (tx) =>
    withProgress(tx, await findProject(tx, id)),
  );
}

export async function createProject(tenant: Tenant, input: CreateProjectRequest): Promise<Project> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const [row] = await tx
      .insert(projects)
      .values({
        companyId: tenant.companyId,
        name: input.name,
        code: input.code ?? null,
        description: input.description ?? null,
        color: input.color ?? null,
        type: input.type,
        status: input.status,
        startDate: input.startDate ?? null,
        endDate: input.endDate ?? null,
      })
      .returning({ id: projects.id });
    return toProject(await findProject(tx, row!.id));
  });
}

export async function updateProject(
  tenant: Tenant,
  id: string,
  change: UpdateProjectRequest,
): Promise<Project> {
  return withTenant(db, tenant.companyId, async (tx) => {
    await findProject(tx, id);
    const patch: Record<string, unknown> = {};
    if ('name' in change) patch.name = change.name;
    if ('code' in change) patch.code = change.code ?? null;
    if ('description' in change) patch.description = change.description ?? null;
    if ('color' in change) patch.color = change.color ?? null;
    if ('type' in change) patch.type = change.type;
    if ('status' in change) patch.status = change.status;
    if ('startDate' in change) patch.startDate = change.startDate ?? null;
    if ('endDate' in change) patch.endDate = change.endDate ?? null;
    await tx.update(projects).set(patch).where(eq(projects.id, id));
    return withProgress(tx, await findProject(tx, id));
  });
}
