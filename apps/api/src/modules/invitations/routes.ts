import { createRoute } from '@hono/zod-openapi';
import {
  acceptInvitationRequestSchema,
  acceptInvitationResponseSchema,
  createInvitationRequestSchema,
  createInvitationResponseSchema,
  invitationIdParamsSchema,
  invitationListResponseSchema,
  invitationPreviewSchema,
  invitationTokenParamsSchema,
  tenantHeadersSchema,
} from '@workforce/validators';
import { createRouter, type AuthedEnv, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireRole } from '../../middleware/rbac.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import {
  acceptInvitation,
  createInvitation,
  listInvitations,
  previewInvitation,
  revokeInvitation,
} from './service.ts';

// Middleware is attached per route, not with router.use('*'): these routers share
// the /api/v1/invitations prefix, and a '*' middleware would apply to all of them.

const createInvitationRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Invitations'],
  summary: 'Invite someone to the company by email',
  description:
    'Admins only. Replaces any pending invitation for the same email. Returns the link token once.',
  security: authSecurity,
  middleware: [requireAuth, requireTenant, requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createInvitationRequestSchema } },
    },
  },
  responses: {
    201: {
      description: 'Invitation created',
      content: { 'application/json': { schema: createInvitationResponseSchema } },
    },
    ...errorResponses(400, 401, 403, 409),
  },
});

const listInvitationsRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Invitations'],
  summary: 'List pending invitations',
  description: 'Admins only.',
  security: authSecurity,
  middleware: [requireAuth, requireTenant, requireRole('admin')] as const,
  request: { headers: tenantHeadersSchema },
  responses: {
    200: {
      description: 'Pending invitations, newest first',
      content: { 'application/json': { schema: invitationListResponseSchema } },
    },
    ...errorResponses(400, 401, 403),
  },
});

const revokeInvitationRoute = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['Invitations'],
  summary: 'Cancel a pending invitation',
  description: 'Admins only. The link stops working.',
  security: authSecurity,
  middleware: [requireAuth, requireTenant, requireRole('admin')] as const,
  request: { headers: tenantHeadersSchema, params: invitationIdParamsSchema },
  responses: {
    204: { description: 'Invitation cancelled' },
    ...errorResponses(400, 401, 403, 404),
  },
});

const previewInvitationRoute = createRoute({
  method: 'get',
  path: '/token/{token}',
  tags: ['Invitations'],
  summary: 'Look up an invitation link',
  description: 'Public: the link itself is the secret. Used by the invite page.',
  request: { params: invitationTokenParamsSchema },
  responses: {
    200: {
      description: 'Who invited you, and to which company',
      content: { 'application/json': { schema: invitationPreviewSchema } },
    },
    ...errorResponses(400, 403, 404, 410),
  },
});

const acceptInvitationRoute = createRoute({
  method: 'post',
  path: '/accept',
  tags: ['Invitations'],
  summary: 'Accept an invitation',
  description: 'The signed-in user must have the invited email. They join the company.',
  security: authSecurity,
  middleware: [requireAuth] as const,
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: acceptInvitationRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'Joined the company',
      content: { 'application/json': { schema: acceptInvitationResponseSchema } },
    },
    ...errorResponses(400, 401, 403, 404, 409, 410),
  },
});

/** Company-scoped admin routes. */
export const invitationsRoutes = createRouter<TenantEnv>();
invitationsRoutes.openapi(createInvitationRoute, async (c) =>
  c.json(await createInvitation(c.var.tenant, c.var.user, c.req.valid('json')), 201),
);
invitationsRoutes.openapi(listInvitationsRoute, async (c) =>
  c.json({ items: await listInvitations(c.var.tenant) }, 200),
);
invitationsRoutes.openapi(revokeInvitationRoute, async (c) => {
  await revokeInvitation(c.var.tenant, c.req.valid('param').id);
  return c.body(null, 204);
});

/** Routes for the person holding the link (not yet in the company). */
export const invitationLinkRoutes = createRouter<AuthedEnv>();
invitationLinkRoutes.openapi(previewInvitationRoute, async (c) =>
  c.json(await previewInvitation(c.req.valid('param').token), 200),
);
invitationLinkRoutes.openapi(acceptInvitationRoute, async (c) =>
  c.json(await acceptInvitation(c.var.user, c.req.valid('json').token), 200),
);
