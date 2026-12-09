import { createRoute } from '@hono/zod-openapi';
import {
  attendanceEventIdParamsSchema,
  attendanceDaysQuerySchema,
  attendanceDaysResponseSchema,
  attendanceEventSchema,
  attendanceLiveQuerySchema,
  attendanceLiveResponseSchema,
  attendanceRequestSchema,
  attendanceSyncRequestSchema,
  attendanceSyncResponseSchema,
  myAttendanceResponseSchema,
  signedUrlResponseSchema,
  tenantHeadersSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireRole } from '../../middleware/rbac.ts';
import { rateLimit } from '../../middleware/rate-limit.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import { getAttendanceDays } from './days-service.ts';
import {
  getLiveBoard,
  getMyAttendance,
  getSelfieUrl,
  recordAttendance,
  syncAttendance,
} from './service.ts';

/** A worker taps a few times a day; this only stops runaway clients and scripts (plan §10). */
const writeLimit = rateLimit({ name: 'attendance-write', limit: 30, windowMs: 60_000 });
const syncLimit = rateLimit({ name: 'attendance-sync', limit: 10, windowMs: 60_000 });

const eventRoute = (type: 'check-in' | 'check-out') =>
  createRoute({
    method: 'post',
    path: `/${type}`,
    tags: ['Attendance'],
    summary: type === 'check-in' ? 'Check in at a site' : 'Check out',
    description:
      'Workers only. The server decides inside/outside the fence with PostGIS (50 m + GPS accuracy, ' +
      'up to 100 m, of slack). Outside: 422 `OUTSIDE_GEOFENCE`, logged for the live board but not ' +
      'stored as attendance. A retry with the same ' +
      '`clientId` returns the stored event with 200.',
    security: authSecurity,
    middleware: [requireRole('worker'), writeLimit] as const,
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
      ...errorResponses(400, 401, 403, 404, 409, 422, 429),
    },
  });

const checkInRoute = eventRoute('check-in');
const checkOutRoute = eventRoute('check-out');

const syncRoute = createRoute({
  method: 'post',
  path: '/sync',
  tags: ['Attendance'],
  summary: 'Send check-ins and check-outs saved offline',
  description:
    'Workers only. Up to 50 events, applied oldest first with the same rules as check-in/out. ' +
    'Each gets a result: `created`, `duplicate` (already stored) or `rejected` (refused for good; ' +
    'drop it). A 5xx means nothing is known: resend the batch, which is safe.',
  security: authSecurity,
  middleware: [requireRole('worker'), syncLimit] as const,
  request: {
    headers: tenantHeadersSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: attendanceSyncRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'One result per event',
      content: { 'application/json': { schema: attendanceSyncResponseSchema } },
    },
    ...errorResponses(400, 401, 403, 429),
  },
});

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

const liveRoute = createRoute({
  method: 'get',
  path: '/live',
  tags: ['Attendance'],
  summary: "Live board: every worker's attendance today",
  description:
    "Admins and managers. Each active worker with status (in, out, not in), today's events, " +
    'review flags (mocked location, accuracy worse than 100 m) and refused outside-fence attempts. ' +
    'Optional `projectId` narrows it to workers assigned to that project or seen there today.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: { headers: tenantHeadersSchema, query: attendanceLiveQuerySchema },
  responses: {
    200: {
      description: 'Live board',
      content: { 'application/json': { schema: attendanceLiveResponseSchema } },
    },
    ...errorResponses(400, 401, 403),
  },
});

const daysRoute = createRoute({
  method: 'get',
  path: '/days',
  tags: ['Attendance'],
  summary: 'Attendance days: present, late, half day, absent …',
  description:
    'Finished days only (the range is cut at yesterday), at most 62 days per call. Workers get ' +
    'their own; admins and managers everyone, or one worker with `workerId`. Days not computed ' +
    'yet are computed on the spot.',
  security: authSecurity,
  request: { headers: tenantHeadersSchema, query: attendanceDaysQuerySchema },
  responses: {
    200: {
      description: 'Days, by date',
      content: { 'application/json': { schema: attendanceDaysResponseSchema } },
    },
    ...errorResponses(400, 401, 403, 404),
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
attendanceRoutes.openapi(syncRoute, async (c) =>
  c.json(await syncAttendance(c.var.tenant, c.var.user.id, c.req.valid('json')), 200),
);
attendanceRoutes.openapi(selfieRoute, async (c) =>
  c.json(await getSelfieUrl(c.var.tenant, c.var.user.id, c.req.valid('param').id), 200),
);
attendanceRoutes.openapi(daysRoute, async (c) =>
  c.json(await getAttendanceDays(c.var.tenant, c.var.user.id, c.req.valid('query')), 200),
);
attendanceRoutes.openapi(liveRoute, async (c) =>
  c.json(await getLiveBoard(c.var.tenant, c.req.valid('query')), 200),
);
attendanceRoutes.openapi(myAttendanceRoute, async (c) =>
  c.json(await getMyAttendance(c.var.tenant, c.var.user.id), 200),
);
