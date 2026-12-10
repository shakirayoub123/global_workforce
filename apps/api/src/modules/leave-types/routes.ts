import { createRoute } from '@hono/zod-openapi';
import {
  createLeaveTypeRequestSchema,
  leaveTypeIdParamsSchema,
  leaveTypeListResponseSchema,
  leaveTypeSchema,
  tenantHeadersSchema,
  updateLeaveTypeRequestSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireRole } from '../../middleware/rbac.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import { createLeaveType, deleteLeaveType, listLeaveTypes, updateLeaveType } from './service.ts';

const one = (description: string) => ({
  description,
  content: { 'application/json': { schema: leaveTypeSchema } },
});

const listRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Leave'],
  summary: 'List leave types',
  description: 'Everyone in the company. Sorted by name.',
  security: authSecurity,
  request: { headers: tenantHeadersSchema },
  responses: {
    200: {
      description: 'Leave types',
      content: { 'application/json': { schema: leaveTypeListResponseSchema } },
    },
    ...errorResponses(400, 401, 403),
  },
});

const createLeaveTypeRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Leave'],
  summary: 'Create a leave type',
  description:
    'Admins only. `yearlyDays: null` means no limit. Codes are unique (409 `CODE_TAKEN`).',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createLeaveTypeRequestSchema } },
    },
  },
  responses: {
    201: one('The new leave type'),
    ...errorResponses(400, 401, 403, 409),
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/{id}',
  tags: ['Leave'],
  summary: 'Update a leave type',
  description:
    'Admins only. A new yearly quota applies to every worker without a quota of their own.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    params: leaveTypeIdParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: updateLeaveTypeRequestSchema } },
    },
  },
  responses: {
    200: one('The updated leave type'),
    ...errorResponses(400, 401, 403, 404, 409),
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['Leave'],
  summary: 'Delete a leave type',
  description: 'Admins only. Leave already taken with it stays on record.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: { headers: tenantHeadersSchema, params: leaveTypeIdParamsSchema },
  responses: {
    204: { description: 'Deleted' },
    ...errorResponses(400, 401, 403, 404),
  },
});

export const leaveTypesRoutes = createRouter<TenantEnv>();
leaveTypesRoutes.use('*', requireAuth, requireTenant);
leaveTypesRoutes.openapi(listRoute, async (c) =>
  c.json({ items: await listLeaveTypes(c.var.tenant) }, 200),
);
leaveTypesRoutes.openapi(createLeaveTypeRoute, async (c) =>
  c.json(await createLeaveType(c.var.tenant, c.req.valid('json')), 201),
);
leaveTypesRoutes.openapi(updateRoute, async (c) =>
  c.json(await updateLeaveType(c.var.tenant, c.req.valid('param').id, c.req.valid('json')), 200),
);
leaveTypesRoutes.openapi(deleteRoute, async (c) => {
  await deleteLeaveType(c.var.tenant, c.req.valid('param').id);
  return c.body(null, 204);
});
