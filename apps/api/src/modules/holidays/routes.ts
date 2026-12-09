import { createRoute } from '@hono/zod-openapi';
import {
  createHolidayRequestSchema,
  holidayIdParamsSchema,
  holidayListQuerySchema,
  holidayListResponseSchema,
  holidaySchema,
  tenantHeadersSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireRole } from '../../middleware/rbac.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import { createHoliday, deleteHoliday, listHolidays } from './service.ts';

const listHolidaysRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Holidays'],
  summary: 'List holidays in a year',
  description: 'Everyone in the company (workers see them on their calendar). Default: this year.',
  security: authSecurity,
  request: { headers: tenantHeadersSchema, query: holidayListQuerySchema },
  responses: {
    200: {
      description: 'Holidays by date',
      content: { 'application/json': { schema: holidayListResponseSchema } },
    },
    ...errorResponses(400, 401, 403),
  },
});

const createHolidayRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Holidays'],
  summary: 'Add a holiday',
  description: 'Admins only. One holiday per date: 409 `HOLIDAY_EXISTS`.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createHolidayRequestSchema } },
    },
  },
  responses: {
    201: {
      description: 'The new holiday',
      content: { 'application/json': { schema: holidaySchema } },
    },
    ...errorResponses(400, 401, 403, 409),
  },
});

const deleteHolidayRoute = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['Holidays'],
  summary: 'Remove a holiday',
  description: 'Admins only.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: { headers: tenantHeadersSchema, params: holidayIdParamsSchema },
  responses: {
    204: { description: 'Removed' },
    ...errorResponses(400, 401, 403, 404),
  },
});

export const holidaysRoutes = createRouter<TenantEnv>();
holidaysRoutes.use('*', requireAuth, requireTenant);
holidaysRoutes.openapi(listHolidaysRoute, async (c) =>
  c.json(await listHolidays(c.var.tenant, c.req.valid('query').year), 200),
);
holidaysRoutes.openapi(createHolidayRoute, async (c) =>
  c.json(await createHoliday(c.var.tenant, c.req.valid('json')), 201),
);
holidaysRoutes.openapi(deleteHolidayRoute, async (c) => {
  await deleteHoliday(c.var.tenant, c.req.valid('param').id);
  return c.body(null, 204);
});
