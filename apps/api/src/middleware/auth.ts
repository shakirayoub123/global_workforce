import { createMiddleware } from 'hono/factory';
import { auth } from '../lib/auth.ts';
import type { AuthedEnv } from '../lib/create-router.ts';
import { ApiError, ErrorCode } from '../lib/errors.ts';

/**
 * Rejects requests without a valid session (cookie or bearer token) with
 * 401 `{ code: "UNAUTHORIZED" }`; otherwise sets `c.var.user` and `c.var.session`.
 */
export const requireAuth = createMiddleware<AuthedEnv>(async (c, next) => {
  const result = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!result) {
    throw new ApiError(401, ErrorCode.UNAUTHORIZED, 'Sign in to continue');
  }
  c.set('user', result.user);
  c.set('session', result.session);
  await next();
});

/** OpenAPI security requirement for routes behind `requireAuth`. */
export const authSecurity: Array<Record<string, string[]>> = [
  { cookieAuth: [] },
  { bearerAuth: [] },
];
