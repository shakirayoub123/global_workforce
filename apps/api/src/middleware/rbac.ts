import type { MembershipRole } from '@workforce/validators';
import { createMiddleware } from 'hono/factory';
import type { TenantEnv } from '../lib/create-router.ts';
import { ApiError, ErrorCode } from '../lib/errors.ts';

/**
 * Allows only these roles in the current company (use after `requireTenant`):
 *   route.use(requireRole('admin', 'manager'))
 * Otherwise 403 FORBIDDEN.
 */
export function requireRole(...roles: MembershipRole[]) {
  return createMiddleware<TenantEnv>(async (c, next) => {
    if (!roles.includes(c.var.tenant.role)) {
      throw new ApiError(403, ErrorCode.FORBIDDEN, 'Your role does not allow this');
    }
    await next();
  });
}
