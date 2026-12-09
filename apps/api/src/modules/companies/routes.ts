import { createRoute } from '@hono/zod-openapi';
import { createCompanyRequestSchema, createCompanyResponseSchema } from '@workforce/validators';
import { createRouter, type AuthedEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { createCompany } from './service.ts';

const createCompanyRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Companies'],
  summary: 'Create a company',
  description:
    'Starts a 14-day trial and makes the signed-in user its admin. Not company-scoped: no X-Company-Id needed.',
  security: authSecurity,
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: createCompanyRequestSchema } },
    },
  },
  responses: {
    201: {
      description: 'The new company and the admin membership',
      content: { 'application/json': { schema: createCompanyResponseSchema } },
    },
    ...errorResponses(400, 401, 409),
  },
});

export const companiesRoutes = createRouter<AuthedEnv>();
companiesRoutes.use('*', requireAuth);
companiesRoutes.openapi(createCompanyRoute, async (c) =>
  c.json(await createCompany(c.var.user.id, c.req.valid('json')), 201),
);
