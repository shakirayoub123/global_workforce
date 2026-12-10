import { createRoute } from '@hono/zod-openapi';
import {
  memberIdParamsSchema,
  tenantHeadersSchema,
  workerSignInLinkCreatedSchema,
  workerSignInLinkSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireRole } from '../../middleware/rbac.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import { createWorkerSignInLink, getWorkerSignInLink, revokeWorkerSignInLink } from './service.ts';

const getLinkRoute = createRoute({
  method: 'get',
  path: '/workers/{id}/sign-in-link',
  tags: ['Members'],
  summary: "Read a worker's magic sign-in link",
  description:
    'Admins only. Returns whether a link exists and when it was last used — never the token itself.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: { headers: tenantHeadersSchema, params: memberIdParamsSchema },
  responses: {
    200: {
      description: 'The link metadata',
      content: { 'application/json': { schema: workerSignInLinkSchema } },
    },
    ...errorResponses(400, 401, 403, 404, 422),
  },
});

const createLinkRoute = createRoute({
  method: 'post',
  path: '/workers/{id}/sign-in-link',
  tags: ['Members'],
  summary: 'Create or rotate a magic sign-in link',
  description:
    "Admins only. If there's already a live link for this worker it is revoked. The token is returned once — copy it now.",
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: { headers: tenantHeadersSchema, params: memberIdParamsSchema },
  responses: {
    201: {
      description: 'The new link, with the token',
      content: { 'application/json': { schema: workerSignInLinkCreatedSchema } },
    },
    ...errorResponses(400, 401, 403, 404, 422),
  },
});

const revokeLinkRoute = createRoute({
  method: 'delete',
  path: '/workers/{id}/sign-in-link',
  tags: ['Members'],
  summary: 'Revoke the magic sign-in link',
  description: 'Admins only. Existing worker sessions keep running; new link visits are refused.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: { headers: tenantHeadersSchema, params: memberIdParamsSchema },
  responses: {
    204: { description: 'Revoked' },
    ...errorResponses(400, 401, 403, 404, 422),
  },
});

export const workerSignInLinksRoutes = createRouter<TenantEnv>();
workerSignInLinksRoutes.use('*', requireAuth, requireTenant);
workerSignInLinksRoutes.openapi(getLinkRoute, async (c) =>
  c.json(await getWorkerSignInLink(c.var.tenant, c.req.valid('param').id), 200),
);
workerSignInLinksRoutes.openapi(createLinkRoute, async (c) =>
  c.json(await createWorkerSignInLink(c.var.tenant, c.req.valid('param').id, c.var.user.id), 201),
);
workerSignInLinksRoutes.openapi(revokeLinkRoute, async (c) => {
  await revokeWorkerSignInLink(c.var.tenant, c.req.valid('param').id);
  return c.body(null, 204);
});
