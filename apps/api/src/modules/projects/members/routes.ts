import { createRoute } from '@hono/zod-openapi';
import {
  addProjectMemberRequestSchema,
  projectIdParamsSchema,
  projectMemberIdParamsSchema,
  projectMemberListResponseSchema,
  projectMemberSchema,
  tenantHeadersSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../../lib/create-router.ts';
import { errorResponses } from '../../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../../middleware/auth.ts';
import { requireRole } from '../../../middleware/rbac.ts';
import { requireTenant } from '../../../middleware/tenant.ts';
import { addProjectMember, listProjectMembers, removeProjectMember } from './service.ts';

const listRoute = createRoute({
  method: 'get',
  path: '/{id}/members',
  tags: ['Projects'],
  summary: 'List the project’s members',
  description: 'Admins and managers.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: { headers: tenantHeadersSchema, params: projectIdParamsSchema },
  responses: {
    200: {
      description: 'Everyone assigned to the project',
      content: { 'application/json': { schema: projectMemberListResponseSchema } },
    },
    ...errorResponses(400, 401, 403, 404),
  },
});

const addRoute = createRoute({
  method: 'post',
  path: '/{id}/members',
  tags: ['Projects'],
  summary: 'Assign someone to the project',
  description: 'Admins only. The person must be a member of this company.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    params: projectIdParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: addProjectMemberRequestSchema } },
    },
  },
  responses: {
    201: {
      description: 'The new assignment',
      content: { 'application/json': { schema: projectMemberSchema } },
    },
    ...errorResponses(400, 401, 403, 404, 409, 422),
  },
});

const removeRoute = createRoute({
  method: 'delete',
  path: '/{id}/members/{membershipId}',
  tags: ['Projects'],
  summary: 'Remove someone from the project',
  description: 'Admins only. Keeps the person’s membership — only the assignment is dropped.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: { headers: tenantHeadersSchema, params: projectMemberIdParamsSchema },
  responses: {
    204: { description: 'Removed' },
    ...errorResponses(400, 401, 403, 404),
  },
});

export const projectMembersRoutes = createRouter<TenantEnv>();
projectMembersRoutes.use('*', requireAuth, requireTenant);
projectMembersRoutes.openapi(listRoute, async (c) =>
  c.json({ items: await listProjectMembers(c.var.tenant, c.req.valid('param').id) }, 200),
);
projectMembersRoutes.openapi(addRoute, async (c) =>
  c.json(
    await addProjectMember(
      c.var.tenant,
      c.req.valid('param').id,
      c.var.user.id,
      c.req.valid('json').membershipId,
    ),
    201,
  ),
);
projectMembersRoutes.openapi(removeRoute, async (c) => {
  const { id, membershipId } = c.req.valid('param');
  await removeProjectMember(c.var.tenant, id, membershipId);
  return c.body(null, 204);
});
