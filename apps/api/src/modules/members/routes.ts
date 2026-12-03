import { createRoute } from '@hono/zod-openapi';
import {
  memberIdParamsSchema,
  memberListResponseSchema,
  memberSchema,
  tenantHeadersSchema,
  updateMemberRequestSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireRole } from '../../middleware/rbac.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import { getMember, listMembers, updateMember } from './service.ts';

const listMembersRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Members'],
  summary: 'List the company’s members',
  description: 'Admins and managers.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: { headers: tenantHeadersSchema },
  responses: {
    200: {
      description: 'Members of the current company',
      content: { 'application/json': { schema: memberListResponseSchema } },
    },
    ...errorResponses(400, 401, 403),
  },
});

const getMemberRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Members'],
  summary: 'Get one member',
  description: 'Admins and managers.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: { headers: tenantHeadersSchema, params: memberIdParamsSchema },
  responses: {
    200: { description: 'The member', content: { 'application/json': { schema: memberSchema } } },
    ...errorResponses(400, 401, 403, 404),
  },
});

const updateMemberRoute = createRoute({
  method: 'patch',
  path: '/{id}',
  tags: ['Members'],
  summary: 'Change a member’s role or status',
  description: 'Admins only. You cannot change your own role or status.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    params: memberIdParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: updateMemberRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'The updated member',
      content: { 'application/json': { schema: memberSchema } },
    },
    ...errorResponses(400, 401, 403, 404, 422),
  },
});

export const membersRoutes = createRouter<TenantEnv>();
membersRoutes.use('*', requireAuth, requireTenant);
membersRoutes.openapi(listMembersRoute, async (c) =>
  c.json({ items: await listMembers(c.var.tenant) }, 200),
);
membersRoutes.openapi(getMemberRoute, async (c) =>
  c.json(await getMember(c.var.tenant, c.req.valid('param').id), 200),
);
membersRoutes.openapi(updateMemberRoute, async (c) =>
  c.json(await updateMember(c.var.tenant, c.req.valid('param').id, c.req.valid('json')), 200),
);
