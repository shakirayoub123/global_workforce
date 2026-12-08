import { createRoute } from '@hono/zod-openapi';
import {
  tenantHeadersSchema,
  updateWorkerProfileRequestSchema,
  workerIdParamsSchema,
  workerListResponseSchema,
  workerSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireRole } from '../../middleware/rbac.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import { getWorker, listWorkers, updateWorkerProfile } from './service.ts';

const listWorkersRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Workers'],
  summary: 'List workers',
  description: 'Admins and managers see every worker in the current company.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: { headers: tenantHeadersSchema },
  responses: {
    200: {
      description: 'Workers in the current company',
      content: { 'application/json': { schema: workerListResponseSchema } },
    },
    ...errorResponses(400, 401, 403),
  },
});

const getWorkerRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Workers'],
  summary: 'Get one worker',
  description: 'Admins and managers.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: { headers: tenantHeadersSchema, params: workerIdParamsSchema },
  responses: {
    200: { description: 'The worker', content: { 'application/json': { schema: workerSchema } } },
    ...errorResponses(400, 401, 403, 404),
  },
});

const updateWorkerProfileRoute = createRoute({
  method: 'put',
  path: '/{id}/profile',
  tags: ['Workers'],
  summary: "Change a worker's profile",
  description:
    'Admins only. Updates the phone, pay type, rate and other profile fields. Null clears a field.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    params: workerIdParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: updateWorkerProfileRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'The updated worker',
      content: { 'application/json': { schema: workerSchema } },
    },
    ...errorResponses(400, 401, 403, 404, 422),
  },
});

export const workersRoutes = createRouter<TenantEnv>();
workersRoutes.use('*', requireAuth, requireTenant);
workersRoutes.openapi(listWorkersRoute, async (c) =>
  c.json({ items: await listWorkers(c.var.tenant) }, 200),
);
workersRoutes.openapi(getWorkerRoute, async (c) =>
  c.json(await getWorker(c.var.tenant, c.req.valid('param').id), 200),
);
workersRoutes.openapi(updateWorkerProfileRoute, async (c) =>
  c.json(
    await updateWorkerProfile(c.var.tenant, c.req.valid('param').id, c.req.valid('json')),
    200,
  ),
);
