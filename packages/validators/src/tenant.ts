import { z } from 'zod';

/** Header naming the company a request acts in (a user can belong to several). */
export const TENANT_HEADER = 'X-Company-Id';

/**
 * Request headers for company-scoped routes. Use as `request: { headers: tenantHeadersSchema }`
 * in `createRoute()` so the header appears in the OpenAPI document and the generated client.
 */
export const tenantHeadersSchema = z.object({
  'x-company-id': z.uuid().meta({ description: 'Company to act in (from GET /api/v1/me)' }),
});
