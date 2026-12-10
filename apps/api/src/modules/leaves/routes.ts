import { createRoute } from '@hono/zod-openapi';
import {
  createLeaveRequestSchema,
  leaveBalanceListResponseSchema,
  leaveBalanceQuerySchema,
  leaveBalanceSchema,
  leaveDecisionRequestSchema,
  leaveIdParamsSchema,
  leaveListQuerySchema,
  leaveListResponseSchema,
  leaveSchema,
  setLeaveBalanceRequestSchema,
  tenantHeadersSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireRole } from '../../middleware/rbac.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import {
  cancelLeave,
  createLeave,
  decideLeave,
  listLeaveBalances,
  listLeaves,
  setLeaveBalance,
} from './service.ts';

const one = (description: string) => ({
  description,
  content: { 'application/json': { schema: leaveSchema } },
});

/* ---------- /leaves ---------- */

const listRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Leave'],
  summary: 'List leave requests',
  description:
    'Workers see their own; admins and managers everyone’s (or one worker’s). Open ones first.',
  security: authSecurity,
  request: { headers: tenantHeadersSchema, query: leaveListQuerySchema },
  responses: {
    200: {
      description: 'Leave requests',
      content: { 'application/json': { schema: leaveListResponseSchema } },
    },
    ...errorResponses(400, 401, 403),
  },
});

const createLeaveRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Leave'],
  summary: 'Ask for leave (worker) or record it (staff)',
  description:
    'Dates within one year; weekly offs and holidays are not charged. Workers: from up to 30 ' +
    'days back; it waits for a manager. Admins and managers: pass `workerId`; approved at ' +
    'once. Errors: 409 `OVERLAPS`, 422 `NOT_ENOUGH_BALANCE`, `NO_WORKING_DAYS`, `TOO_OLD`.',
  security: authSecurity,
  request: {
    headers: tenantHeadersSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createLeaveRequestSchema } },
    },
  },
  responses: {
    201: one('The leave request'),
    ...errorResponses(400, 401, 403, 404, 409, 422),
  },
});

const decideRoute = createRoute({
  method: 'post',
  path: '/{id}/decision',
  tags: ['Leave'],
  summary: 'Approve or reject a leave request',
  description:
    'Admins and managers. A rejection needs a note for the worker. Approving marks the days ' +
    'as leave.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: {
    headers: tenantHeadersSchema,
    params: leaveIdParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: leaveDecisionRequestSchema } },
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
  tags: ['Leave'],
  summary: 'Cancel leave',
  description:
    'Workers: their own, while pending or before it starts (409 `ALREADY_STARTED`). Admins ' +
    'and managers: any pending or approved leave.',
  security: authSecurity,
  request: { headers: tenantHeadersSchema, params: leaveIdParamsSchema },
  responses: {
    200: one('The cancelled leave'),
    ...errorResponses(400, 401, 403, 404, 409),
  },
});

export const leavesRoutes = createRouter<TenantEnv>();
leavesRoutes.use('*', requireAuth, requireTenant);
leavesRoutes.openapi(listRoute, async (c) =>
  c.json({ items: await listLeaves(c.var.tenant, c.var.user.id, c.req.valid('query')) }, 200),
);
leavesRoutes.openapi(createLeaveRoute, async (c) =>
  c.json(await createLeave(c.var.tenant, c.var.user.id, c.req.valid('json')), 201),
);
leavesRoutes.openapi(decideRoute, async (c) =>
  c.json(
    await decideLeave(c.var.tenant, c.var.user.id, c.req.valid('param').id, c.req.valid('json')),
    200,
  ),
);
leavesRoutes.openapi(cancelRoute, async (c) =>
  c.json(await cancelLeave(c.var.tenant, c.var.user.id, c.req.valid('param').id), 200),
);

/* ---------- /leave-balances ---------- */

const balancesRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Leave'],
  summary: 'Leave balances',
  description:
    'Per worker and leave type for a year (default: this year): quota, used, pending and ' +
    'available days. Workers see only their own.',
  security: authSecurity,
  request: { headers: tenantHeadersSchema, query: leaveBalanceQuerySchema },
  responses: {
    200: {
      description: 'Balances',
      content: { 'application/json': { schema: leaveBalanceListResponseSchema } },
    },
    ...errorResponses(400, 401, 403),
  },
});

const setBalanceRoute = createRoute({
  method: 'put',
  path: '/',
  tags: ['Leave'],
  summary: 'Set a worker’s quota',
  description: 'Admins only. Replaces the type’s yearly quota for this worker and year.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: setLeaveBalanceRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'The worker’s balance for that type and year',
      content: { 'application/json': { schema: leaveBalanceSchema } },
    },
    ...errorResponses(400, 401, 403, 404),
  },
});

export const leaveBalancesRoutes = createRouter<TenantEnv>();
leaveBalancesRoutes.use('*', requireAuth, requireTenant);
leaveBalancesRoutes.openapi(balancesRoute, async (c) =>
  c.json(await listLeaveBalances(c.var.tenant, c.var.user.id, c.req.valid('query')), 200),
);
leaveBalancesRoutes.openapi(setBalanceRoute, async (c) =>
  c.json(await setLeaveBalance(c.var.tenant, c.req.valid('json')), 200),
);
