import { isUuid } from '@workforce/db';
import { TENANT_HEADER } from '@workforce/validators';
import { createMiddleware } from 'hono/factory';
import type { TenantEnv } from '../lib/create-router.ts';
import { ApiError, ErrorCode } from '../lib/errors.ts';
import { resolveTenant } from '../lib/tenant.ts';

/**
 * Picks the company for this request from the `X-Company-Id` header and checks the
 * signed-in user may act in it; sets `c.var.tenant`. Use after `requireAuth`:
 * `router.use('*', requireAuth, requireTenant)`.
 * Services then run their queries in `withTenant(db, tenant.companyId, (tx) => ...)`.
 */
export const requireTenant = createMiddleware<TenantEnv>(async (c, next) => {
  const companyId = c.req.header(TENANT_HEADER);
  if (!companyId) {
    throw new ApiError(400, 'COMPANY_REQUIRED', `Send the ${TENANT_HEADER} header`);
  }
  if (!isUuid(companyId)) {
    throw new ApiError(400, ErrorCode.VALIDATION_ERROR, `${TENANT_HEADER} must be a UUID`);
  }
  c.set('tenant', await resolveTenant(c.var.user.id, companyId));
  await next();
});
