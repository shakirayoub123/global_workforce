import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  memberships,
  projects,
  taskAssignees,
  taskComments,
  tasks,
  users,
  withTenant,
  type Tx,
} from '@workforce/db';
import type {
  CreateTaskCommentRequest,
  CreateTaskRequest,
  Task,
  TaskComment,
  TaskAssignee,
  TaskDetail,
  TaskStatus,
  UpdateTaskRequest,
} from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import type { Tenant } from '../../lib/tenant.ts';
import { companyTimezone } from '../attendance/days-service.ts';
import { localDate } from '../attendance/days.ts';
import { projectRollUp, rollUp, type ProjectRolled, type TaskNode } from './progress.ts';

const isStaff = (tenant: Tenant) => tenant.role !== 'worker';

/** Live tasks of these projects (or the whole company), for the roll-up. */
export async function taskNodes(tx: Tx, projectIds?: string[]): Promise<TaskNode[]> {
  if (projectIds?.length === 0) return [];
  return tx
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      parentId: tasks.parentId,
      status: tasks.status,
      progress: tasks.progress,
    })
    .from(tasks)
    .where(
      and(isNull(tasks.deletedAt), ...(projectIds ? [inArray(tasks.projectId, projectIds)] : [])),
    );
}

/** Progress of every project in the company (projects without tasks are absent). */
export async function projectProgress(tx: Tx): Promise<Map<string, ProjectRolled>> {
  return projectRollUp(await taskNodes(tx));
}

/** Live assignees of the given tasks, by task id. */
async function assigneesOf(tx: Tx, taskIds: string[]): Promise<Map<string, TaskAssignee[]>> {
  const out = new Map<string, TaskAssignee[]>();
  if (taskIds.length === 0) return out;
  const rows = await tx
    .select({
      taskId: taskAssignees.taskId,
      id: memberships.id,
      name: users.name,
      employeeCode: memberships.employeeCode,
    })
    .from(taskAssignees)
    .innerJoin(memberships, eq(memberships.id, taskAssignees.membershipId))
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(inArray(taskAssignees.taskId, taskIds), isNull(taskAssignees.deletedAt)))
    .orderBy(asc(users.name));
  for (const r of rows) {
    const list = out.get(r.taskId) ?? [];
    list.push({ id: r.id, name: r.name, employeeCode: r.employeeCode });
    out.set(r.taskId, list);
  }
  return out;
}

/** Task rows as the API returns them, with roll-up, assignees and `overdue`. */
async function toTasks(tx: Tx, companyId: string, where: ReturnType<typeof and>): Promise<Task[]> {
  const rows = await tx
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      projectName: projects.name,
      parentId: tasks.parentId,
      title: tasks.title,
      description: tasks.description,
      status: tasks.status,
      priority: tasks.priority,
      dueDate: tasks.dueDate,
      completedAt: tasks.completedAt,
      createdAt: tasks.createdAt,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(isNull(tasks.deletedAt), where))
    .orderBy(asc(tasks.createdAt));
  if (rows.length === 0) return [];

  const rolled = rollUp(await taskNodes(tx, [...new Set(rows.map((r) => r.projectId))]));
  const people = await assigneesOf(
    tx,
    rows.map((r) => r.id),
  );
  const today = localDate(new Date(), await companyTimezone(tx, companyId));
  return rows.map((r) => {
    const roll = rolled.get(r.id) ?? { progress: 0, subtaskCount: 0, subtasksDone: 0 };
    return {
      ...r,
      overdue: r.status !== 'done' && !!r.dueDate && r.dueDate < today,
      progress: roll.progress,
      subtaskCount: roll.subtaskCount,
      subtasksDone: roll.subtasksDone,
      assignees: people.get(r.id) ?? [],
      completedAt: r.completedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

/** Ids of live tasks assigned to a membership. */
async function assignedTaskIds(tx: Tx, membershipId: string): Promise<string[]> {
  const rows = await tx
    .select({ taskId: taskAssignees.taskId })
    .from(taskAssignees)
    .where(and(eq(taskAssignees.membershipId, membershipId), isNull(taskAssignees.deletedAt)));
  return rows.map((r) => r.taskId);
}

/**
 * Tasks, oldest first. Workers get only the tasks assigned to them; admins and managers
 * any, filtered by project, assignee (`mine` = themselves) and status.
 */
export async function listTasks(
  tenant: Tenant,
  query: { projectId?: string; mine?: boolean; assigneeId?: string; status?: TaskStatus },
): Promise<Task[]> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const conditions = [];
    const assignee =
      !isStaff(tenant) || query.mine ? tenant.membershipId : (query.assigneeId ?? null);
    if (assignee) {
      const ids = await assignedTaskIds(tx, assignee);
      if (ids.length === 0) return [];
      conditions.push(inArray(tasks.id, ids));
    }
    if (query.projectId) conditions.push(eq(tasks.projectId, query.projectId));
    if (query.status) conditions.push(eq(tasks.status, query.status));
    return toTasks(tx, tenant.companyId, and(...conditions));
  });
}

/** A live task, or a 404; workers only see tasks assigned to them. */
async function findTask(tx: Tx, tenant: Tenant, id: string) {
  const [row] = await tx
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      parentId: tasks.parentId,
      status: tasks.status,
    })
    .from(tasks)
    .where(and(eq(tasks.id, id), isNull(tasks.deletedAt)));
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Task not found');
  if (!isStaff(tenant) && !(await assignedTaskIds(tx, tenant.membershipId)).includes(id)) {
    throw new ApiError(404, ErrorCode.NOT_FOUND, 'Task not found');
  }
  return row;
}

async function detail(tx: Tx, tenant: Tenant, id: string): Promise<TaskDetail> {
  const [task] = await toTasks(tx, tenant.companyId, eq(tasks.id, id));
  if (!task) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Task not found');
  const subtasks = await toTasks(tx, tenant.companyId, eq(tasks.parentId, id));
  return { ...task, subtasks };
}

/** One task with its direct subtasks. */
export async function getTask(tenant: Tenant, id: string): Promise<TaskDetail> {
  return withTenant(db, tenant.companyId, async (tx) => {
    await findTask(tx, tenant, id);
    return detail(tx, tenant, id);
  });
}

/** Every id must be a live, active membership of the company. */
async function checkAssignees(tx: Tx, ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return unique;
  const found = await tx
    .select({ id: memberships.id })
    .from(memberships)
    .where(
      and(
        inArray(memberships.id, unique),
        eq(memberships.status, 'active'),
        isNull(memberships.deletedAt),
      ),
    );
  if (found.length !== unique.length) {
    throw new ApiError(422, 'INVALID_ASSIGNEE', 'Assign only active people of this company');
  }
  return unique;
}

/** Makes the task's live assignees exactly `ids` (soft-deletes the rest). */
async function setAssignees(
  tx: Tx,
  companyId: string,
  userId: string,
  taskId: string,
  ids: string[],
) {
  const current = await tx
    .select({ id: taskAssignees.id, membershipId: taskAssignees.membershipId })
    .from(taskAssignees)
    .where(and(eq(taskAssignees.taskId, taskId), isNull(taskAssignees.deletedAt)));
  const removed = current.filter((c) => !ids.includes(c.membershipId)).map((c) => c.id);
  if (removed.length) {
    await tx
      .update(taskAssignees)
      .set({ deletedAt: new Date() })
      .where(inArray(taskAssignees.id, removed));
  }
  const have = new Set(current.map((c) => c.membershipId));
  const added = ids.filter((id) => !have.has(id));
  if (added.length) {
    await tx
      .insert(taskAssignees)
      .values(
        added.map((membershipId) => ({ companyId, taskId, membershipId, assignedBy: userId })),
      );
  }
}

/** Admins and managers create a task or a subtask (in the parent's project). */
export async function createTask(
  tenant: Tenant,
  userId: string,
  input: CreateTaskRequest,
): Promise<TaskDetail> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, input.projectId), isNull(projects.deletedAt)));
    if (!project) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Project not found');
    if (input.parentId) {
      const parent = await findTask(tx, tenant, input.parentId);
      if (parent.projectId !== input.projectId) {
        throw new ApiError(
          422,
          'PARENT_IN_OTHER_PROJECT',
          'A subtask belongs to the same project as its parent',
        );
      }
    }
    const assigneeIds = await checkAssignees(tx, input.assigneeIds);
    const [row] = await tx
      .insert(tasks)
      .values({
        companyId: tenant.companyId,
        projectId: input.projectId,
        parentId: input.parentId ?? null,
        title: input.title,
        description: input.description || null,
        priority: input.priority,
        dueDate: input.dueDate ?? null,
        createdBy: userId,
      })
      .returning({ id: tasks.id });
    await setAssignees(tx, tenant.companyId, userId, row!.id, assigneeIds);
    return detail(tx, tenant, row!.id);
  });
}

const WORKER_FIELDS = new Set(['status', 'progress']);

/**
 * Changes a task. Workers: only `status` and `progress`, on tasks assigned to them.
 * Progress can't be set on a task with subtasks; it comes from them.
 */
export async function updateTask(
  tenant: Tenant,
  userId: string,
  id: string,
  change: UpdateTaskRequest,
): Promise<TaskDetail> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const current = await findTask(tx, tenant, id);
    if (!isStaff(tenant) && Object.keys(change).some((k) => !WORKER_FIELDS.has(k))) {
      throw new ApiError(403, ErrorCode.FORBIDDEN, 'You can change only the status and progress');
    }
    if (change.progress !== undefined) {
      const [child] = await tx
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.parentId, id), isNull(tasks.deletedAt)))
        .limit(1);
      if (child) {
        throw new ApiError(
          422,
          'PROGRESS_FROM_SUBTASKS',
          'This task’s progress comes from its subtasks; update those instead',
        );
      }
    }

    const patch: Partial<typeof tasks.$inferInsert> = {};
    if (change.title !== undefined) patch.title = change.title;
    if (change.description !== undefined) patch.description = change.description || null;
    if (change.priority !== undefined) patch.priority = change.priority;
    if (change.dueDate !== undefined) patch.dueDate = change.dueDate;
    if (change.progress !== undefined) patch.progress = change.progress;
    if (change.status !== undefined && change.status !== current.status) {
      patch.status = change.status;
      patch.completedAt = change.status === 'done' ? new Date() : null;
    }
    if (Object.keys(patch).length) await tx.update(tasks).set(patch).where(eq(tasks.id, id));
    if (change.assigneeIds) {
      await setAssignees(
        tx,
        tenant.companyId,
        userId,
        id,
        await checkAssignees(tx, change.assigneeIds),
      );
    }
    return detail(tx, tenant, id);
  });
}

/* ---------- Comments ---------- */

/** A task's comments, oldest first; for anyone who can see the task. */
export async function listTaskComments(
  tenant: Tenant,
  userId: string,
  taskId: string,
): Promise<TaskComment[]> {
  return withTenant(db, tenant.companyId, async (tx) => {
    await findTask(tx, tenant, taskId);
    const rows = await tx
      .select({
        id: taskComments.id,
        taskId: taskComments.taskId,
        authorId: taskComments.authorId,
        authorName: users.name,
        body: taskComments.body,
        createdAt: taskComments.createdAt,
      })
      .from(taskComments)
      .innerJoin(users, eq(users.id, taskComments.authorId))
      .where(and(eq(taskComments.taskId, taskId), isNull(taskComments.deletedAt)))
      .orderBy(asc(taskComments.createdAt));
    return rows.map(({ authorId, ...r }) => ({
      ...r,
      mine: authorId === userId,
      createdAt: r.createdAt.toISOString(),
    }));
  });
}

/** Adds a comment; workers only on tasks assigned to them. */
export async function addTaskComment(
  tenant: Tenant,
  userId: string,
  taskId: string,
  input: CreateTaskCommentRequest,
): Promise<TaskComment> {
  return withTenant(db, tenant.companyId, async (tx) => {
    await findTask(tx, tenant, taskId);
    const [row] = await tx
      .insert(taskComments)
      .values({ companyId: tenant.companyId, taskId, authorId: userId, body: input.body })
      .returning({ id: taskComments.id, createdAt: taskComments.createdAt });
    const [author] = await tx.select({ name: users.name }).from(users).where(eq(users.id, userId));
    return {
      id: row!.id,
      taskId,
      authorName: author?.name ?? '',
      mine: true,
      body: input.body,
      createdAt: row!.createdAt.toISOString(),
    };
  });
}

/** Soft-deletes a task and all its subtasks, at any depth. */
export async function deleteTask(tenant: Tenant, id: string): Promise<void> {
  await withTenant(db, tenant.companyId, async (tx) => {
    const task = await findTask(tx, tenant, id);
    const nodes = await taskNodes(tx, [task.projectId]);
    const doomed = new Set([id]);
    // Grow the set until no task has a parent in it that isn't in it too.
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of nodes) {
        if (n.parentId && doomed.has(n.parentId) && !doomed.has(n.id)) {
          doomed.add(n.id);
          grew = true;
        }
      }
    }
    await tx
      .update(tasks)
      .set({ deletedAt: new Date() })
      .where(inArray(tasks.id, [...doomed]));
  });
}
