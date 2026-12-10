import {
  companies,
  eq,
  inArray,
  leaveTypes,
  memberships,
  newId,
  projects,
  shifts,
  taskAssignees,
  taskComments,
  tasks,
  users,
  workerProfiles,
} from '@workforce/db';
import {
  createCompanyResponseSchema,
  errorResponseSchema,
  memberSchema,
  projectSchema,
  taskCommentListResponseSchema,
  taskCommentSchema,
  taskDetailSchema,
  taskListResponseSchema,
  TENANT_HEADER,
} from '@workforce/validators';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../app.ts';
import { db, pool } from '../../lib/db.ts';
import { projectRollUp, rollUp, type TaskNode } from './progress.ts';

const node = (
  id: string,
  parentId: string | null,
  status: TaskNode['status'] = 'todo',
  progress = 0,
): TaskNode => ({ id, projectId: 'p', parentId, status, progress });

describe('progress roll-up', () => {
  it('averages subtasks at every depth, and done means 100', () => {
    const nodes = [
      node('a', null),
      node('a1', 'a', 'done'),
      node('a2', 'a'),
      node('a2x', 'a2', 'in_progress', 50),
      node('a2y', 'a2', 'todo', 0),
      node('b', null, 'in_progress', 40),
    ];
    const r = rollUp(nodes);
    expect(r.get('a2')).toEqual({ progress: 25, subtaskCount: 2, subtasksDone: 0 });
    // a = avg(100, 25) = 62.5 → 63
    expect(r.get('a')).toEqual({ progress: 63, subtaskCount: 2, subtasksDone: 1 });
    expect(r.get('b')!.progress).toBe(40);
    // Project: avg(63, 40) = 51.5 → 52; one of two top-level tasks… none done.
    expect(projectRollUp(nodes).get('p')).toEqual({ progress: 52, taskCount: 2, tasksDone: 0 });
  });

  it('lets a done parent count as 100 even with open subtasks', () => {
    const r = rollUp([node('a', null, 'done'), node('a1', 'a')]);
    expect(r.get('a')!.progress).toBe(100);
  });
});

const json = { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' };

// Integration: needs a migrated database in DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)('tasks', () => {
  const run = newId().slice(-8);
  let adminAuth: Record<string, string> = {};
  let workerAuth: Record<string, string> = {};
  let companyId = '';
  let workerId = '';
  let otherWorkerId = '';
  let projectId = '';
  let otherProjectId = '';

  const call = (auth: Record<string, string>, path: string, init: RequestInit = {}) =>
    app.request(`/api/v1${path}`, {
      ...init,
      headers: { ...json, ...auth, [TENANT_HEADER]: companyId },
    });
  const send = (auth: Record<string, string>, method: string, path: string, body: unknown) =>
    call(auth, path, { method, body: JSON.stringify(body) });
  const errorCode = async (res: Response) => errorResponseSchema.parse(await res.json()).code;
  const create = async (body: Record<string, unknown>) => {
    const res = await send(adminAuth, 'POST', '/tasks', { projectId, ...body });
    expect(res.status).toBe(201);
    return taskDetailSchema.parse(await res.json());
  };
  const project = async () =>
    projectSchema.parse(await (await call(adminAuth, `/projects/${projectId}`)).json());

  beforeAll(async () => {
    const signUp = await app.request('/api/v1/auth/sign-up/email', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        name: 'Tara Admin',
        email: `t-admin-${run}@example.test`,
        password: 'correct horse battery',
      }),
    });
    adminAuth = { Authorization: `Bearer ${signUp.headers.get('set-auth-token')}` };
    const company = await app.request('/api/v1/companies', {
      method: 'POST',
      headers: { ...json, ...adminAuth },
      body: JSON.stringify({ name: `Task Co ${run}` }),
    });
    const created = createCompanyResponseSchema.parse(await company.json());
    companyId = created.company.id;

    for (const [i, name] of ['Tilak Worker', 'Usha Worker'].entries()) {
      const res = await send(adminAuth, 'POST', '/members/workers', {
        name,
        employeeCode: `T${i}-${run}`,
        pin: '4826',
      });
      const id = memberSchema.parse(await res.json()).id;
      if (i === 0) workerId = id;
      else otherWorkerId = id;
    }
    const login = await app.request('/api/v1/auth/pin-login', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        companyCode: created.company.slug,
        employeeCode: `T0-${run}`,
        pin: '4826',
      }),
    });
    workerAuth = { Authorization: `Bearer ${login.headers.get('set-auth-token')}` };

    for (const name of ['Tower A', 'Tower B']) {
      const res = await send(adminAuth, 'POST', '/projects', { name });
      const id = ((await res.json()) as { id: string }).id;
      if (name === 'Tower A') projectId = id;
      else otherProjectId = id;
    }
  });

  afterAll(async () => {
    if (companyId) {
      const people = await db
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(eq(memberships.companyId, companyId));
      await db.delete(taskComments).where(eq(taskComments.companyId, companyId));
      await db.delete(taskAssignees).where(eq(taskAssignees.companyId, companyId));
      // Subtasks reference their parents: clear the links, then the rows.
      await db.update(tasks).set({ parentId: null }).where(eq(tasks.companyId, companyId));
      await db.delete(tasks).where(eq(tasks.companyId, companyId));
      await db.delete(projects).where(eq(projects.companyId, companyId));
      await db.delete(workerProfiles).where(eq(workerProfiles.companyId, companyId));
      await db.delete(memberships).where(eq(memberships.companyId, companyId));
      await db.delete(shifts).where(eq(shifts.companyId, companyId));
      await db.delete(leaveTypes).where(eq(leaveTypes.companyId, companyId));
      await db.delete(companies).where(eq(companies.id, companyId));
      await db.delete(users).where(
        inArray(
          users.id,
          people.map((p) => p.userId),
        ),
      );
    }
    await pool.end();
  });

  it('builds a tree whose progress rolls up to the project', async () => {
    expect(await project()).toMatchObject({ progress: null, taskCount: 0 });

    const slab = await create({ title: 'Cast the slab', dueDate: '2026-01-15', priority: 'high' });
    expect(slab).toMatchObject({
      status: 'todo',
      progress: 0,
      overdue: true, // due in the past and not done
      subtasks: [],
    });
    const rebar = await create({ title: 'Tie rebar', parentId: slab.id, assigneeIds: [workerId] });
    await create({ title: 'Pour concrete', parentId: slab.id });
    expect(rebar.assignees).toEqual([
      expect.objectContaining({ id: workerId, name: 'Tilak Worker' }),
    ]);

    const parent = taskDetailSchema.parse(
      await (await call(adminAuth, `/tasks/${slab.id}`)).json(),
    );
    expect(parent).toMatchObject({ subtaskCount: 2, subtasksDone: 0 });
    expect(parent.subtasks.map((s) => s.title)).toEqual(['Tie rebar', 'Pour concrete']);

    // The worker does their part.
    const half = await send(workerAuth, 'PATCH', `/tasks/${rebar.id}`, {
      status: 'in_progress',
      progress: 50,
    });
    expect(taskDetailSchema.parse(await half.json())).toMatchObject({ progress: 50 });
    expect((await project()).progress).toBe(25); // slab = avg(50, 0)

    const done = await send(workerAuth, 'PATCH', `/tasks/${rebar.id}`, { status: 'done' });
    expect(taskDetailSchema.parse(await done.json())).toMatchObject({
      status: 'done',
      progress: 100,
      completedAt: expect.any(String),
    });
    expect(await project()).toMatchObject({ progress: 50, taskCount: 1, tasksDone: 0 });

    // Progress of a parent comes from its subtasks.
    const direct = await send(adminAuth, 'PATCH', `/tasks/${slab.id}`, { progress: 90 });
    expect(await errorCode(direct)).toBe('PROGRESS_FROM_SUBTASKS');
  });

  it('shows workers only their tasks and lets them change only status and progress', async () => {
    const mine = taskListResponseSchema.parse(await (await call(workerAuth, '/tasks')).json());
    expect(mine.items.map((t) => t.title)).toEqual(['Tie rebar']);

    const other = await create({ title: 'Fix scaffolding', assigneeIds: [otherWorkerId] });
    expect((await call(workerAuth, `/tasks/${other.id}`)).status).toBe(404);
    expect((await send(workerAuth, 'PATCH', `/tasks/${other.id}`, { progress: 10 })).status).toBe(
      404,
    );

    const rebar = mine.items[0]!;
    const rename = await send(workerAuth, 'PATCH', `/tasks/${rebar.id}`, { title: 'Renamed' });
    expect(rename.status).toBe(403);
    expect((await send(workerAuth, 'POST', '/tasks', { projectId, title: 'Mine' })).status).toBe(
      403,
    );

    // Staff filter by assignee.
    const usha = taskListResponseSchema.parse(
      await (await call(adminAuth, `/tasks?assigneeId=${otherWorkerId}`)).json(),
    );
    expect(usha.items.map((t) => t.title)).toEqual(['Fix scaffolding']);
  });

  it('checks assignees and the parent’s project', async () => {
    const bad = await send(adminAuth, 'POST', '/tasks', {
      projectId,
      title: 'Ghost work',
      assigneeIds: [newId()],
    });
    expect(await errorCode(bad)).toBe('INVALID_ASSIGNEE');

    const parent = await create({ title: 'Parent in A' });
    const elsewhere = await send(adminAuth, 'POST', '/tasks', {
      projectId: otherProjectId,
      parentId: parent.id,
      title: 'Child in B',
    });
    expect(await errorCode(elsewhere)).toBe('PARENT_IN_OTHER_PROJECT');

    // Replacing assignees.
    const res = await send(adminAuth, 'PATCH', `/tasks/${parent.id}`, {
      assigneeIds: [workerId, otherWorkerId],
    });
    expect(taskDetailSchema.parse(await res.json()).assignees).toHaveLength(2);
    const fewer = await send(adminAuth, 'PATCH', `/tasks/${parent.id}`, {
      assigneeIds: [otherWorkerId],
    });
    expect(taskDetailSchema.parse(await fewer.json()).assignees.map((a) => a.id)).toEqual([
      otherWorkerId,
    ]);
  });

  it('keeps a conversation on a task for the people who can see it', async () => {
    const task = await create({ title: 'Check shuttering', assigneeIds: [workerId] });
    const hidden = await create({ title: 'Not yours' });

    const ask = await send(adminAuth, 'POST', `/tasks/${task.id}/comments`, {
      body: 'Use the new plywood sheets',
    });
    expect(ask.status).toBe(201);
    const reply = await send(workerAuth, 'POST', `/tasks/${task.id}/comments`, {
      body: '  Done, photos tomorrow  ',
    });
    expect(taskCommentSchema.parse(await reply.json())).toMatchObject({
      body: 'Done, photos tomorrow',
      authorName: 'Tilak Worker',
      mine: true,
    });

    const list = taskCommentListResponseSchema.parse(
      await (await call(workerAuth, `/tasks/${task.id}/comments`)).json(),
    );
    expect(list.items.map((c) => [c.authorName, c.mine])).toEqual([
      ['Tara Admin', false],
      ['Tilak Worker', true],
    ]);

    expect((await call(workerAuth, `/tasks/${hidden.id}/comments`)).status).toBe(404);
    expect(
      (await send(workerAuth, 'POST', `/tasks/${hidden.id}/comments`, { body: 'Hi' })).status,
    ).toBe(404);
    expect(
      (await send(adminAuth, 'POST', `/tasks/${task.id}/comments`, { body: ' ' })).status,
    ).toBe(400);
  });

  it('deletes a task with all its subtasks', async () => {
    const top = await create({ title: 'Paint' });
    const mid = await create({ title: 'Prime walls', parentId: top.id });
    const leaf = await create({ title: 'Sand walls', parentId: mid.id });
    expect((await call(adminAuth, `/tasks/${top.id}`, { method: 'DELETE' })).status).toBe(204);
    for (const id of [top.id, mid.id, leaf.id]) {
      expect((await call(adminAuth, `/tasks/${id}`)).status).toBe(404);
    }
  });
});
