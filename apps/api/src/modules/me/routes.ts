import { createRoute } from '@hono/zod-openapi';
import { meResponseSchema } from '@workforce/validators';
import { createRouter, type AuthedEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { getMe } from './service.ts';

const getMeRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Auth'],
  summary: 'Signed-in user and their companies',
  description: 'Bootstrap call for web and mobile after signing in.',
  security: authSecurity,
  responses: {
    200: {
      description: 'The signed-in user',
      content: { 'application/json': { schema: meResponseSchema } },
    },
    ...errorResponses(401),
  },
});

export const meRoutes = createRouter<AuthedEnv>();
meRoutes.use('*', requireAuth);
meRoutes.openapi(getMeRoute, async (c) => c.json(await getMe(c.var.user), 200));
