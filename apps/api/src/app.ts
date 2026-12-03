import { cors } from 'hono/cors';
import { requestId } from 'hono/request-id';
import { createRouter } from './lib/create-router.ts';
import { env } from './lib/env.ts';
import { errorHandler, notFoundHandler } from './middleware/error-handler.ts';
import { healthRoutes } from './modules/health/routes.ts';

export const API_PREFIX = '/api/v1';

export const openApiConfig = {
  openapi: '3.1.0',
  info: { title: 'Workforce API', version: '1.0.0' },
} as const;

export const app = createRouter();

app.use('*', requestId());
app.use(
  `${API_PREFIX}/*`,
  cors({ origin: env.APP_URL, credentials: true, exposeHeaders: ['X-Request-Id'] }),
);

// Modules
app.route(`${API_PREFIX}/health`, healthRoutes);

// OpenAPI document (source for @workforce/api-client)
app.doc31(`${API_PREFIX}/openapi.json`, openApiConfig);

app.notFound(notFoundHandler);
app.onError(errorHandler);
