import { createRoute } from '@hono/zod-openapi';
import { healthResponseSchema } from '@workforce/validators';
import { createRouter } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { getHealth } from './service.ts';

const getHealthRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['System'],
  summary: 'Health check',
  responses: {
    200: {
      description: 'The API is up',
      content: { 'application/json': { schema: healthResponseSchema } },
    },
    ...errorResponses(),
  },
});

export const healthRoutes = createRouter().openapi(getHealthRoute, (c) =>
  c.json(healthResponseSchema.parse(getHealth()), 200),
);
