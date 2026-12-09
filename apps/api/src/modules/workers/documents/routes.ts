import { createRoute } from '@hono/zod-openapi';
import {
  createWorkerDocumentRequestSchema,
  signedUrlResponseSchema,
  tenantHeadersSchema,
  workerDocumentIdParamsSchema,
  workerDocumentListResponseSchema,
  workerDocumentSchema,
  workerIdParamsSchema,
} from '@workforce/validators';
import { createRouter, type TenantEnv } from '../../../lib/create-router.ts';
import { errorResponses } from '../../../lib/openapi.ts';
import { authSecurity, requireAuth } from '../../../middleware/auth.ts';
import { requireRole } from '../../../middleware/rbac.ts';
import { requireTenant } from '../../../middleware/tenant.ts';
import {
  createWorkerDocument,
  deleteWorkerDocument,
  getWorkerDocumentUrl,
  listWorkerDocuments,
} from './service.ts';

const listRoute = createRoute({
  method: 'get',
  path: '/{id}/documents',
  tags: ['Workers'],
  summary: "List a worker's documents",
  description: 'Admins and managers. Newest first, with expiry status.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: { headers: tenantHeadersSchema, params: workerIdParamsSchema },
  responses: {
    200: {
      description: "The worker's documents",
      content: { 'application/json': { schema: workerDocumentListResponseSchema } },
    },
    ...errorResponses(400, 401, 403, 404),
  },
});

const createDocumentRoute = createRoute({
  method: 'post',
  path: '/{id}/documents',
  tags: ['Workers'],
  summary: 'Attach an uploaded document to a worker',
  description:
    'Admins only. Upload the file first with `POST /uploads` (purpose `worker_document`) and pass its key as `fileKey`.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: {
    headers: tenantHeadersSchema,
    params: workerIdParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: createWorkerDocumentRequestSchema } },
    },
  },
  responses: {
    201: {
      description: 'The new document',
      content: { 'application/json': { schema: workerDocumentSchema } },
    },
    ...errorResponses(400, 401, 403, 404, 409, 422),
  },
});

const urlRoute = createRoute({
  method: 'get',
  path: '/{id}/documents/{documentId}/url',
  tags: ['Workers'],
  summary: 'Get a short-lived link to view a document',
  description: 'Admins and managers. The link expires after a few minutes.',
  security: authSecurity,
  middleware: [requireRole('admin', 'manager')] as const,
  request: { headers: tenantHeadersSchema, params: workerDocumentIdParamsSchema },
  responses: {
    200: {
      description: 'Link to the file',
      content: { 'application/json': { schema: signedUrlResponseSchema } },
    },
    ...errorResponses(400, 401, 403, 404),
  },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/{id}/documents/{documentId}',
  tags: ['Workers'],
  summary: 'Remove a document',
  description: 'Admins only. Soft delete.',
  security: authSecurity,
  middleware: [requireRole('admin')] as const,
  request: { headers: tenantHeadersSchema, params: workerDocumentIdParamsSchema },
  responses: {
    204: { description: 'Removed' },
    ...errorResponses(400, 401, 403, 404),
  },
});

export const workerDocumentsRoutes = createRouter<TenantEnv>();
workerDocumentsRoutes.use('*', requireAuth, requireTenant);
workerDocumentsRoutes.openapi(listRoute, async (c) =>
  c.json({ items: await listWorkerDocuments(c.var.tenant, c.req.valid('param').id) }, 200),
);
workerDocumentsRoutes.openapi(createDocumentRoute, async (c) =>
  c.json(
    await createWorkerDocument(
      c.var.tenant,
      c.var.user.id,
      c.req.valid('param').id,
      c.req.valid('json'),
    ),
    201,
  ),
);
workerDocumentsRoutes.openapi(urlRoute, async (c) => {
  const { id, documentId } = c.req.valid('param');
  return c.json(await getWorkerDocumentUrl(c.var.tenant, id, documentId), 200);
});
workerDocumentsRoutes.openapi(deleteRoute, async (c) => {
  const { id, documentId } = c.req.valid('param');
  await deleteWorkerDocument(c.var.tenant, id, documentId);
  return c.body(null, 204);
});
