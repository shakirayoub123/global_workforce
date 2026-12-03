import { healthResponseSchema } from '@workforce/validators';
import { Hono } from 'hono';

export const healthRoutes = new Hono();

healthRoutes.get('/', (c) => {
  const body = healthResponseSchema.parse({
    status: 'ok',
    time: new Date().toISOString(),
  });
  return c.json(body);
});
