import { createRoute } from '@hono/zod-openapi';
import {
  createRegularizationRequestSchema,
  regularizationDecisionRequestSchema,
  regularizationIdParamsSchema,
  regularizationListQuerySchema,
  regularizationListResponseSchema,
  regularizationSchema,
  tenantHeadersSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireRole } from '../../middleware/rbac.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import {
  cancelRegularization,
  createRegularization,
  decideRegularization,
  listRegularizations,
} from './service.ts';

const one = (description: string) => ({
  description,
  content: { 'application/json': { schema: regularizationSchema } },
});

const listRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Regularizations'],
  summary: 'List attendance fix requests',
  description:
    'Workers see their own; admins and managers everyone’s (or one worker’s). Open ones first.',
  security: authSecurity,
  request: { headers: tenantHeadersSchema, query: regularizationListQuerySchema },
  responses: {
    200: {
      description: 'Requests',
      content: { 'application/json': { schema: regularizationListResponseSchema } },
    },
    ...errorResponses(400, 401, 403),
  },
});

const createRegularizationRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Regularizations'],
  summary: 'Ask to fix a day (worker) or fix it directly (staff)',
  description:
    'A past day, with the real check-in and/or check-out time (local "HH:MM") and a reason. ' +
    'Workers: up to 30 days back, one open request per day (409 `PENDING_EXISTS`); it waits ' +
    'for a manager. Admins and managers: pass `workerId`; the fix is approved at once.',
  security: authSecurity,
  request: {
    headers: tenantHeadersSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createRegularizationRequestSchema } },
    },
  },
  responses: {
    201: one('The request'),
    ...errorResponses(400, 401, 403, 404, 409, 422),
  },
});

const decideRoute = createRoute({
  method: 'post',
  path: '/{id}/decision',
  tags: ['Regularizations'],
  summary: 'Approve or reject a fix request',
  description:
    'Admins and managers. A rejection needs a note for the worker. Approving recomputes the day.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: {
    headers: tenantHeadersSchema,
    params: regularizationIdParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: regularizationDecisionRequestSchema } },
    },
  },
  responses: {
    200: one('The decided request'),
    ...errorResponses(400, 401, 403, 404, 409),
  },
});

const cancelRoute = createRoute({
  method: 'post',
  path: '/{id}/cancel',
  tags: ['Regularizations'],
  summary: 'Withdraw your open fix request',
  description: 'Workers, for their own pending requests.',
  security: authSecurity,
  middleware: [requireRole('worker')] as const,
  request: { headers: tenantHeadersSchema, params: regularizationIdParamsSchema },
  responses: {
    200: one('The cancelled request'),
    ...errorResponses(400, 401, 403, 404),
  },
});

export const regularizationsRoutes = createRouter<TenantEnv>();
regularizationsRoutes.use('*', requireAuth, requireTenant);
regularizationsRoutes.openapi(listRoute, async (c) =>
  c.json(
    { items: await listRegularizations(c.var.tenant, c.var.user.id, c.req.valid('query')) },
    200,
  ),
);
regularizationsRoutes.openapi(createRegularizationRoute, async (c) =>
  c.json(await createRegularization(c.var.tenant, c.var.user.id, c.req.valid('json')), 201),
);
regularizationsRoutes.openapi(decideRoute, async (c) =>
  c.json(
    await decideRegularization(
      c.var.tenant,
      c.var.user.id,
      c.req.valid('param').id,
      c.req.valid('json'),
    ),
    200,
  ),
);
regularizationsRoutes.openapi(cancelRoute, async (c) =>
  c.json(await cancelRegularization(c.var.tenant, c.var.user.id, c.req.valid('param').id), 200),
);
