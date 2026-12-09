import { createRoute } from '@hono/zod-openapi';
import {
  createProjectRequestSchema,
  projectIdParamsSchema,
  projectListResponseSchema,
  projectSchema,
  tenantHeadersSchema,
  updateProjectRequestSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireRole } from '../../middleware/rbac.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import { createProject, getProject, listProjects, updateProject } from './service.ts';

const listProjectsRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Projects'],
  summary: 'List projects',
  description: 'Admins and managers see every project in the current company.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: { headers: tenantHeadersSchema },
  responses: {
    200: {
      description: 'Projects in the current company',
      content: { 'application/json': { schema: projectListResponseSchema } },
    },
    ...errorResponses(400, 401, 403),
  },
});

const getProjectRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Projects'],
  summary: 'Get one project',
  description: 'Admins and managers.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: { headers: tenantHeadersSchema, params: projectIdParamsSchema },
  responses: {
    200: { description: 'The project', content: { 'application/json': { schema: projectSchema } } },
    ...errorResponses(400, 401, 403, 404),
  },
});

const createProjectRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Projects'],
  summary: 'Create a project',
  description:
    'Admins only. Regular projects track attendance, GPS projects require a geofence (S2.3).',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createProjectRequestSchema } },
    },
  },
  responses: {
    201: {
      description: 'The new project',
      content: { 'application/json': { schema: projectSchema } },
    },
    ...errorResponses(400, 401, 403, 422),
  },
});

const updateProjectRoute = createRoute({
  method: 'patch',
  path: '/{id}',
  tags: ['Projects'],
  summary: 'Update a project',
  description: 'Admins only.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    params: projectIdParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: updateProjectRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'The updated project',
      content: { 'application/json': { schema: projectSchema } },
    },
    ...errorResponses(400, 401, 403, 404, 422),
  },
});

export const projectsRoutes = createRouter<TenantEnv>();
projectsRoutes.use('*', requireAuth, requireTenant);
projectsRoutes.openapi(listProjectsRoute, async (c) =>
  c.json({ items: await listProjects(c.var.tenant) }, 200),
);
projectsRoutes.openapi(getProjectRoute, async (c) =>
  c.json(await getProject(c.var.tenant, c.req.valid('param').id), 200),
);
projectsRoutes.openapi(createProjectRoute, async (c) =>
  c.json(await createProject(c.var.tenant, c.req.valid('json')), 201),
);
projectsRoutes.openapi(updateProjectRoute, async (c) =>
  c.json(await updateProject(c.var.tenant, c.req.valid('param').id, c.req.valid('json')), 200),
);
