import { cors } from 'hono/cors';
import { requestId } from 'hono/request-id';
import { AUTH_BASE_PATH, auth } from './lib/auth.ts';
import { createRouter } from './lib/create-router.ts';
import { env } from './lib/env.ts';
import { errorHandler, notFoundHandler } from './middleware/error-handler.ts';
import { attendanceRoutes } from './modules/attendance/routes.ts';
import { companiesRoutes } from './modules/companies/routes.ts';
import { healthRoutes } from './modules/health/routes.ts';
import { holidaysRoutes } from './modules/holidays/routes.ts';
import { leaveTypesRoutes } from './modules/leave-types/routes.ts';
import { leaveBalancesRoutes, leavesRoutes } from './modules/leaves/routes.ts';
import { tasksRoutes } from './modules/tasks/routes.ts';
import { invitationLinkRoutes, invitationsRoutes } from './modules/invitations/routes.ts';
import { meRoutes } from './modules/me/routes.ts';
import { membersRoutes } from './modules/members/routes.ts';
import { projectMembersRoutes } from './modules/projects/members/routes.ts';
import { projectsRoutes } from './modules/projects/routes.ts';
import { projectSitesRoutes } from './modules/projects/sites/routes.ts';
import { localDiskStorage, LOCAL_STORAGE_PATH } from './lib/storage.ts';
import { regularizationsRoutes } from './modules/regularizations/routes.ts';
import { shiftsRoutes } from './modules/shifts/routes.ts';
import { localStorageRoutes } from './modules/storage/local-routes.ts';
import { uploadsRoutes } from './modules/uploads/routes.ts';
import { workerDocumentsRoutes } from './modules/workers/documents/routes.ts';
import { workersRoutes } from './modules/workers/routes.ts';
import { workerSignInLinksRoutes } from './modules/worker-sign-in-links/routes.ts';

export const API_PREFIX = '/api/v1';

export const openApiConfig = {
  openapi: '3.1.0',
  info: { title: 'Workforce API', version: '1.0.0' },
} as const;

export const app = createRouter();

app.use('*', requestId());
app.use(
  `${API_PREFIX}/*`,
  cors({
    origin: env.APP_URL,
    credentials: true,
    // set-auth-token: the session token the bearer plugin returns on sign-in.
    exposeHeaders: ['X-Request-Id', 'set-auth-token'],
  }),
);

// Better Auth endpoints (sign-up/email, sign-in/email, sign-out, get-session, ...).
// They are Better Auth's own routes, so they are not in this OpenAPI document.
app.on(['GET', 'POST'], `${AUTH_BASE_PATH}/*`, (c) => auth.handler(c.req.raw));

// Modules
app.route(`${API_PREFIX}/health`, healthRoutes);
app.route(`${API_PREFIX}/me`, meRoutes);
app.route(`${API_PREFIX}/companies`, companiesRoutes);
// Sibling router at the same prefix for /members/workers/{id}/sign-in-link.
app.route(`${API_PREFIX}/members`, workerSignInLinksRoutes);
app.route(`${API_PREFIX}/members`, membersRoutes);
// /workers/{id}/documents first, like the project sub-routers below.
app.route(`${API_PREFIX}/workers`, workerDocumentsRoutes);
app.route(`${API_PREFIX}/workers`, workersRoutes);
app.route(`${API_PREFIX}/uploads`, uploadsRoutes);
app.route(`${API_PREFIX}/attendance`, attendanceRoutes);
app.route(`${API_PREFIX}/shifts`, shiftsRoutes);
app.route(`${API_PREFIX}/holidays`, holidaysRoutes);
app.route(`${API_PREFIX}/regularizations`, regularizationsRoutes);
app.route(`${API_PREFIX}/leave-types`, leaveTypesRoutes);
app.route(`${API_PREFIX}/leaves`, leavesRoutes);
app.route(`${API_PREFIX}/leave-balances`, leaveBalancesRoutes);
app.route(`${API_PREFIX}/tasks`, tasksRoutes);
// Development and tests only (STORAGE_DRIVER=local): stands in for R2. Not in the OpenAPI document.
if (localDiskStorage) app.route(LOCAL_STORAGE_PATH, localStorageRoutes(localDiskStorage));
// Sub-routers (same prefix) handle /projects/{id}/members and /sites; mount
// them first so routes under /{id}/... are matched before the generic ones.
app.route(`${API_PREFIX}/projects`, projectMembersRoutes);
app.route(`${API_PREFIX}/projects`, projectSitesRoutes);
app.route(`${API_PREFIX}/projects`, projectsRoutes);
app.route(`${API_PREFIX}/invitations`, invitationLinkRoutes);
app.route(`${API_PREFIX}/invitations`, invitationsRoutes);

// OpenAPI document (source for @workforce/api-client)
app.openAPIRegistry.registerComponent('securitySchemes', 'cookieAuth', {
  type: 'apiKey',
  in: 'cookie',
  name: 'better-auth.session_token',
  description: 'Web: session cookie set by sign-in.',
});
app.openAPIRegistry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  description: 'Mobile: the token from the set-auth-token header returned by sign-in.',
});
app.doc31(`${API_PREFIX}/openapi.json`, openApiConfig);

app.notFound(notFoundHandler);
app.onError(errorHandler);
