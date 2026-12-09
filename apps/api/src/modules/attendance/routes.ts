import { createRoute } from '@hono/zod-openapi';
import {
  attendanceEventIdParamsSchema,
  attendanceEventSchema,
  attendanceRequestSchema,
  myAttendanceResponseSchema,
  signedUrlResponseSchema,
  tenantHeadersSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireRole } from '../../middleware/rbac.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import { getMyAttendance, getSelfieUrl, recordAttendance } from './service.ts';

const eventRoute = (type: 'check-in' | 'check-out') =>
  createRoute({
    method: 'post',
    path: `/${type}`,
    tags: ['Attendance'],
    summary: type === 'check-in' ? 'Check in at a site' : 'Check out',
    description:
      'Workers only. The server decides inside/outside the fence with PostGIS (50 m + GPS accuracy, ' +
      'up to 100 m, of slack). Outside: 422 `OUTSIDE_GEOFENCE`, nothing stored. A retry with the same ' +
      '`clientId` returns the stored event with 200.',
    security: authSecurity,
    middleware: [requireRole('worker')] as const,
    request: {
      headers: tenantHeadersSchema,
      body: {
        required: true,
        content: { 'application/json': { schema: attendanceRequestSchema } },
      },
    },
    responses: {
      201: {
        description: 'Recorded',
        content: { 'application/json': { schema: attendanceEventSchema } },
      },
      200: {
        description: 'Already recorded (same clientId)',
        content: { 'application/json': { schema: attendanceEventSchema } },
      },
      ...errorResponses(400, 401, 403, 404, 409, 422),
    },
  });

const checkInRoute = eventRoute('check-in');
const checkOutRoute = eventRoute('check-out');

const myAttendanceRoute = createRoute({
  method: 'get',
  path: '/me',
  tags: ['Attendance'],
  summary: "The signed-in worker's attendance today",
  description:
    "Workers only. Today's events and state, and the GPS projects and sites they can check in at.",
  security: authSecurity,
  middleware: [requireRole('worker')] as const,
  request: { headers: tenantHeadersSchema },
  responses: {
    200: {
      description: 'Attendance today',
      content: { 'application/json': { schema: myAttendanceResponseSchema } },
    },
    ...errorResponses(400, 401, 403),
  },
});

const selfieRoute = createRoute({
  method: 'get',
  path: '/events/{id}/selfie',
  tags: ['Attendance'],
  summary: "Get a short-lived link to an event's selfie",
  description:
    "Admins and managers for anyone's event; workers for their own. The link expires after a few minutes.",
  security: authSecurity,
  request: { headers: tenantHeadersSchema, params: attendanceEventIdParamsSchema },
  responses: {
    200: {
      description: 'Link to the photo',
      content: { 'application/json': { schema: signedUrlResponseSchema } },
    },
    ...errorResponses(400, 401, 403, 404),
  },
});

export const attendanceRoutes = createRouter<TenantEnv>();
attendanceRoutes.use('*', requireAuth, requireTenant);
attendanceRoutes.openapi(checkInRoute, async (c) => {
  const { event, created } = await recordAttendance(
    c.var.tenant,
    c.var.user.id,
    'check_in',
    c.req.valid('json'),
  );
  return created ? c.json(event, 201) : c.json(event, 200);
});
attendanceRoutes.openapi(checkOutRoute, async (c) => {
  const { event, created } = await recordAttendance(
    c.var.tenant,
    c.var.user.id,
    'check_out',
    c.req.valid('json'),
  );
  return created ? c.json(event, 201) : c.json(event, 200);
});
attendanceRoutes.openapi(selfieRoute, async (c) =>
  c.json(await getSelfieUrl(c.var.tenant, c.var.user.id, c.req.valid('param').id), 200),
);
attendanceRoutes.openapi(myAttendanceRoute, async (c) =>
  c.json(await getMyAttendance(c.var.tenant, c.var.user.id), 200),
);
