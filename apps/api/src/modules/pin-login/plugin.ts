import { pinLoginRequestSchema } from '@workforce/validators';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { ApiError } from '../../lib/errors.ts';
import { verifyWorkerPin } from './service.ts';

const STATUS = { 401: 'UNAUTHORIZED', 403: 'FORBIDDEN' } as const;

/** Our `ApiError` as Better Auth's error, keeping the `{ code, message }` body. */
function toAuthError(error: ApiError): APIError {
  const status = STATUS[error.status as keyof typeof STATUS] ?? 'BAD_REQUEST';
  return new APIError(status, { code: error.code, message: error.message });
}

/**
 * `POST /api/v1/auth/pin-login` (plan §6.1): worker sign-in with company code,
 * employee code and PIN. A Better Auth plugin, so a correct PIN produces exactly
 * the same session as email sign-in: cookie for the web, `set-auth-token` for mobile.
 * The PIN rules live in ./service.ts.
 */
export const pinLogin = () =>
  ({
    id: 'pin-login',
    endpoints: {
      pinLogin: createAuthEndpoint(
        '/pin-login',
        { method: 'POST', body: pinLoginRequestSchema },
        async (ctx) => {
          let who: Awaited<ReturnType<typeof verifyWorkerPin>>;
          try {
            who = await verifyWorkerPin(ctx.body);
          } catch (error) {
            throw error instanceof ApiError ? toAuthError(error) : error;
          }
          const user = await ctx.context.internalAdapter.findUserById(who.userId);
          const session = user && (await ctx.context.internalAdapter.createSession(user.id));
          if (!user || !session) {
            throw new APIError('INTERNAL_SERVER_ERROR', {
              code: 'FAILED_TO_CREATE_SESSION',
              message: 'Could not sign you in. Please try again.',
            });
          }
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ token: session.token, companyId: who.companyId });
        },
      ),
    },
    // Per-IP limit on top of the per-worker lock (Better Auth enables rate limits in production).
    rateLimit: [{ pathMatcher: (path: string) => path === '/pin-login', window: 60, max: 10 }],
  }) satisfies BetterAuthPlugin;
