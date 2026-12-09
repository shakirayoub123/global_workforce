import { createRoute } from '@hono/zod-openapi';
import {
  createUploadRequestSchema,
  createUploadResponseSchema,
  tenantHeadersSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../lib/create-router.ts';
import { errorResponses } from '../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../middleware/auth.ts';
import { requireTenant } from '../../middleware/tenant.ts';
import { createUpload } from './service.ts';

const createUploadRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Uploads'],
  summary: 'Get a presigned URL to upload one file',
  description:
    'Send the file body to `uploadUrl` with `method` and `headers`, then pass `key` to the endpoint that uses the file. ' +
    'Who may upload, which types and how large depend on `purpose`: `worker_document` (admins; ' +
    'JPEG, PNG, WebP, PDF; 10 MB) or `selfie` (workers; JPEG, PNG, WebP; 2 MB).',
  security: authSecurity,
  request: {
    headers: tenantHeadersSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createUploadRequestSchema } },
    },
  },
  responses: {
    201: {
      description: 'Where to upload the file',
      content: { 'application/json': { schema: createUploadResponseSchema } },
    },
    ...errorResponses(400, 401, 403, 422),
  },
});

export const uploadsRoutes = createRouter<TenantEnv>();
uploadsRoutes.use('*', requireAuth, requireTenant);
uploadsRoutes.openapi(createUploadRoute, (c) =>
  c.json(createUpload(c.var.tenant, c.var.user.id, c.req.valid('json')), 201),
);
