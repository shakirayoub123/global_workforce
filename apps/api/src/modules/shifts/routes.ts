import { createRoute } from '@hono/zod-openapi';
import {
  createShiftRequestSchema,
  shiftIdParamsSchema,
  shiftListResponseSchema,
  shiftSchema,
  tenantHeadersSchema,
  updateShiftRequestSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireRole } from '../../middleware/rbac.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import { createShift, deleteShift, listShifts, updateShift } from './service.ts';

const listShiftsRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Shifts'],
  summary: 'List shifts',
  description: 'Admins and managers. The default shift comes first.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: { headers: tenantHeadersSchema },
  responses: {
    200: {
      description: 'Shifts',
      content: { 'application/json': { schema: shiftListResponseSchema } },
    },
    ...errorResponses(400, 401, 403),
  },
});

const createShiftRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Shifts'],
  summary: 'Create a shift',
  description:
    'Admins only. Same-day shifts (end after start). The first shift, or one sent with ' +
    '`isDefault: true`, becomes the default.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createShiftRequestSchema } },
    },
  },
  responses: {
    201: { description: 'The new shift', content: { 'application/json': { schema: shiftSchema } } },
    ...errorResponses(400, 401, 403, 422),
  },
});

const updateShiftRoute = createRoute({
  method: 'patch',
  path: '/{id}',
  tags: ['Shifts'],
  summary: 'Update a shift',
  description: 'Admins only. `isDefault: true` makes it the default instead of the current one.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    params: shiftIdParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: updateShiftRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'The updated shift',
      content: { 'application/json': { schema: shiftSchema } },
    },
    ...errorResponses(400, 401, 403, 404, 422),
  },
});

const deleteShiftRoute = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['Shifts'],
  summary: 'Delete a shift',
  description:
    'Admins only. Its workers move to the default shift. The default itself: 409 `DEFAULT_SHIFT`.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: { headers: tenantHeadersSchema, params: shiftIdParamsSchema },
  responses: {
    204: { description: 'Deleted' },
    ...errorResponses(400, 401, 403, 404, 409),
  },
});

export const shiftsRoutes = createRouter<TenantEnv>();
shiftsRoutes.use('*', requireAuth, requireTenant);
shiftsRoutes.openapi(listShiftsRoute, async (c) =>
  c.json({ items: await listShifts(c.var.tenant) }, 200),
);
shiftsRoutes.openapi(createShiftRoute, async (c) =>
  c.json(await createShift(c.var.tenant, c.req.valid('json')), 201),
);
shiftsRoutes.openapi(updateShiftRoute, async (c) =>
  c.json(await updateShift(c.var.tenant, c.req.valid('param').id, c.req.valid('json')), 200),
);
shiftsRoutes.openapi(deleteShiftRoute, async (c) => {
  await deleteShift(c.var.tenant, c.req.valid('param').id);
  return c.body(null, 204);
});
