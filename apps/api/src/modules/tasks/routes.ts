import { createRoute } from '@hono/zod-openapi';
import {
  createTaskCommentRequestSchema,
  createTaskRequestSchema,
  taskCommentListResponseSchema,
  taskCommentSchema,
  taskDetailSchema,
  taskIdParamsSchema,
  taskListQuerySchema,
  taskListResponseSchema,
  tenantHeadersSchema,
  updateTaskRequestSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireRole } from '../../middleware/rbac.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import {
  addTaskComment,
  createTask,
  deleteTask,
  getTask,
  listTaskComments,
  listTasks,
  updateTask,
} from './service.ts';

const detail = (description: string) => ({
  description,
  content: { 'application/json': { schema: taskDetailSchema } },
});

const listRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Tasks'],
  summary: 'List tasks',
  description:
    'Workers get the tasks assigned to them. Admins and managers: any, by project, ' +
    'assignee (`mine=true` for themselves) and status. Flat, oldest first; `parentId` ' +
    'gives the tree.',
  security: authSecurity,
  request: { headers: tenantHeadersSchema, query: taskListQuerySchema },
  responses: {
    200: {
      description: 'Tasks',
      content: { 'application/json': { schema: taskListResponseSchema } },
    },
    ...errorResponses(400, 401, 403),
  },
});

const getRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Tasks'],
  summary: 'Get a task with its subtasks',
  description: 'Workers: only tasks assigned to them.',
  security: authSecurity,
  request: { headers: tenantHeadersSchema, params: taskIdParamsSchema },
  responses: {
    200: detail('The task'),
    ...errorResponses(400, 401, 403, 404),
  },
});

const createTaskRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Tasks'],
  summary: 'Create a task or subtask',
  description: 'Admins and managers. A subtask (`parentId`) stays in its parent’s project.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: {
    headers: tenantHeadersSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createTaskRequestSchema } },
    },
  },
  responses: {
    201: detail('The new task'),
    ...errorResponses(400, 401, 403, 404, 422),
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/{id}',
  tags: ['Tasks'],
  summary: 'Update a task',
  description:
    'Admins and managers: anything. Workers: only `status` and `progress` of their own ' +
    'tasks. Progress of a task with subtasks comes from them (422 `PROGRESS_FROM_SUBTASKS`).',
  security: authSecurity,
  request: {
    headers: tenantHeadersSchema,
    params: taskIdParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: updateTaskRequestSchema } },
    },
  },
  responses: {
    200: detail('The updated task'),
    ...errorResponses(400, 401, 403, 404, 422),
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['Tasks'],
  summary: 'Delete a task',
  description: 'Admins and managers. Its subtasks go too.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: { headers: tenantHeadersSchema, params: taskIdParamsSchema },
  responses: {
    204: { description: 'Deleted' },
    ...errorResponses(400, 401, 403, 404),
  },
});

const listCommentsRoute = createRoute({
  method: 'get',
  path: '/{id}/comments',
  tags: ['Tasks'],
  summary: 'List a task’s comments',
  description: 'Oldest first. Anyone who can see the task (workers: their own tasks).',
  security: authSecurity,
  request: { headers: tenantHeadersSchema, params: taskIdParamsSchema },
  responses: {
    200: {
      description: 'Comments',
      content: { 'application/json': { schema: taskCommentListResponseSchema } },
    },
    ...errorResponses(400, 401, 403, 404),
  },
});

const addCommentRoute = createRoute({
  method: 'post',
  path: '/{id}/comments',
  tags: ['Tasks'],
  summary: 'Comment on a task',
  description: 'Anyone who can see the task (workers: their own tasks).',
  security: authSecurity,
  request: {
    headers: tenantHeadersSchema,
    params: taskIdParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createTaskCommentRequestSchema } },
    },
  },
  responses: {
    201: {
      description: 'The new comment',
      content: { 'application/json': { schema: taskCommentSchema } },
    },
    ...errorResponses(400, 401, 403, 404),
  },
});

export const tasksRoutes = createRouter<TenantEnv>();
tasksRoutes.use('*', requireAuth, requireTenant);
tasksRoutes.openapi(listRoute, async (c) =>
  c.json({ items: await listTasks(c.var.tenant, c.req.valid('query')) }, 200),
);
tasksRoutes.openapi(getRoute, async (c) =>
  c.json(await getTask(c.var.tenant, c.req.valid('param').id), 200),
);
tasksRoutes.openapi(createTaskRoute, async (c) =>
  c.json(await createTask(c.var.tenant, c.var.user.id, c.req.valid('json')), 201),
);
tasksRoutes.openapi(updateRoute, async (c) =>
  c.json(
    await updateTask(c.var.tenant, c.var.user.id, c.req.valid('param').id, c.req.valid('json')),
    200,
  ),
);
tasksRoutes.openapi(listCommentsRoute, async (c) =>
  c.json(
    { items: await listTaskComments(c.var.tenant, c.var.user.id, c.req.valid('param').id) },
    200,
  ),
);
tasksRoutes.openapi(addCommentRoute, async (c) =>
  c.json(
    await addTaskComment(c.var.tenant, c.var.user.id, c.req.valid('param').id, c.req.valid('json')),
    201,
  ),
);
tasksRoutes.openapi(deleteRoute, async (c) => {
  await deleteTask(c.var.tenant, c.req.valid('param').id);
  return c.body(null, 204);
});
