import { createRoute } from '@hono/zod-openapi';
import {
  createProjectSiteRequestSchema,
  projectIdParamsSchema,
  projectSiteIdParamsSchema,
  projectSiteListResponseSchema,
  projectSiteSchema,
  tenantHeadersSchema,
  updateProjectSiteRequestSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../../lib/create-router.ts';
import { errorResponses } from '../../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../../middleware/auth.ts';
import { requireRole } from '../../../middleware/rbac.ts';
import { requireTenant } from '../../../middleware/tenant.ts';
import {
  createProjectSite,
  deleteProjectSite,
  listProjectSites,
  updateProjectSite,
} from './service.ts';

const listRoute = createRoute({
  method: 'get',
  path: '/{id}/sites',
  tags: ['Projects'],
  summary: 'List a project’s sites',
  description: 'Admins and managers.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: { headers: tenantHeadersSchema, params: projectIdParamsSchema },
  responses: {
    200: {
      description: 'Sites on the project',
      content: { 'application/json': { schema: projectSiteListResponseSchema } },
    },
    ...errorResponses(400, 401, 403, 404),
  },
});

const createSiteRoute = createRoute({
  method: 'post',
  path: '/{id}/sites',
  tags: ['Projects'],
  summary: 'Add a site to a project',
  description: 'Admins only. Give one of circle (centre + radius) or polygon (closed ring).',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    params: projectIdParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createProjectSiteRequestSchema } },
    },
  },
  responses: {
    201: {
      description: 'The new site',
      content: { 'application/json': { schema: projectSiteSchema } },
    },
    ...errorResponses(400, 401, 403, 404, 422),
  },
});

const updateSiteRoute = createRoute({
  method: 'patch',
  path: '/{id}/sites/{siteId}',
  tags: ['Projects'],
  summary: 'Update a site',
  description: 'Admins only.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    params: projectSiteIdParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: updateProjectSiteRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'The updated site',
      content: { 'application/json': { schema: projectSiteSchema } },
    },
    ...errorResponses(400, 401, 403, 404, 422),
  },
});

const deleteSiteRoute = createRoute({
  method: 'delete',
  path: '/{id}/sites/{siteId}',
  tags: ['Projects'],
  summary: 'Remove a site',
  description: 'Admins only. Soft delete.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: { headers: tenantHeadersSchema, params: projectSiteIdParamsSchema },
  responses: {
    204: { description: 'Removed' },
    ...errorResponses(400, 401, 403, 404),
  },
});

export const projectSitesRoutes = createRouter<TenantEnv>();
projectSitesRoutes.use('*', requireAuth, requireTenant);
projectSitesRoutes.openapi(listRoute, async (c) =>
  c.json({ items: await listProjectSites(c.var.tenant, c.req.valid('param').id) }, 200),
);
projectSitesRoutes.openapi(createSiteRoute, async (c) =>
  c.json(await createProjectSite(c.var.tenant, c.req.valid('param').id, c.req.valid('json')), 201),
);
projectSitesRoutes.openapi(updateSiteRoute, async (c) => {
  const { id, siteId } = c.req.valid('param');
  return c.json(await updateProjectSite(c.var.tenant, id, siteId, c.req.valid('json')), 200);
});
projectSitesRoutes.openapi(deleteSiteRoute, async (c) => {
  const { id, siteId } = c.req.valid('param');
  await deleteProjectSite(c.var.tenant, id, siteId);
  return c.body(null, 204);
});
