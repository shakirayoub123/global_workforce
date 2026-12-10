import { and, eq, isNull, memberships, users, companies } from '@workforce/db';
import {
  consumeWorkerLinkRequestSchema,
  type ConsumeWorkerLinkResponse,
} from '@workforce/validators';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { z } from 'zod';
import { db } from '../../lib/db.ts';
import { env } from '../../lib/env.ts';
import { consumeWorkerSignInLink } from './service.ts';

/** Our own cookie name for a worker session, separate from Better Auth's default. */
export const WORKER_COOKIE = 'wf_worker';

/** Cookie options shared by set/clear so there's one source of truth. */
function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: env.NODE_ENV === 'production',
    path: '/',
  };
}

/**
 * `POST /api/v1/auth/worker-link/consume` (public): swap a magic-link token for
 * a worker session. The session goes in our own `wf_worker` cookie — never in
 * Better Auth's default cookie — so an admin signed in on the same browser
 * keeps their own session running untouched.
 */
export const workerLink = () =>
  ({
    id: 'worker-link',
    endpoints: {
      consumeWorkerLink: createAuthEndpoint(
        '/worker-link/consume',
        { method: 'POST', body: consumeWorkerLinkRequestSchema },
        async (ctx) => {
          const found = await consumeWorkerSignInLink(ctx.body.token);
          if (!found) {
            throw new APIError('UNAUTHORIZED', {
              code: 'INVALID_LINK',
              message: 'This sign-in link is no longer valid. Ask the admin for a new one.',
            });
          }

          // Load the identity pieces the worker home needs in one query.
          const [row] = await db
            .select({
              userId: memberships.userId,
              name: users.name,
              employeeCode: memberships.employeeCode,
              companyName: companies.name,
              companySlug: companies.slug,
            })
            .from(memberships)
            .innerJoin(users, eq(users.id, memberships.userId))
            .innerJoin(companies, eq(companies.id, memberships.companyId))
            .where(and(eq(memberships.id, found.membershipId), isNull(memberships.deletedAt)));
          if (!row || !row.employeeCode) {
            throw new APIError('UNAUTHORIZED', {
              code: 'INVALID_LINK',
              message: 'This sign-in link no longer points at a worker.',
            });
          }

          const user = await ctx.context.internalAdapter.findUserById(row.userId);
          const session = user && (await ctx.context.internalAdapter.createSession(user.id));
          if (!user || !session) {
            throw new APIError('INTERNAL_SERVER_ERROR', {
              code: 'FAILED_TO_CREATE_SESSION',
              message: 'Could not sign you in. Please try again.',
            });
          }

          // Set OUR cookie (not Better Auth's), so the admin's `better-auth.session_token`
          // stays untouched. Web pages read `wf_worker` and send it as `Authorization: Bearer`
          // (the bearer plugin handles it from there).
          ctx.setCookie(WORKER_COOKIE, session.token, {
            ...cookieOptions(),
            maxAge: 60 * 60 * 24 * 30, // 30 days — same as Better Auth's default
          });

          const body: ConsumeWorkerLinkResponse = {
            membershipId: found.membershipId,
            companyId: found.companyId,
            companyName: row.companyName,
            companySlug: row.companySlug,
            name: row.name,
            employeeCode: row.employeeCode,
          };
          return ctx.json(body);
        },
      ),

      /** Sign the worker out of this browser without touching the admin cookie. */
      signOutWorkerLink: createAuthEndpoint(
        '/worker-link/sign-out',
        { method: 'POST', body: z.object({}).optional() },
        async (ctx) => {
          ctx.setCookie(WORKER_COOKIE, '', { ...cookieOptions(), maxAge: 0 });
          return ctx.json({ ok: true });
        },
      ),
    },
    // Limit guessing.
    rateLimit: [
      { pathMatcher: (path: string) => path === '/worker-link/consume', window: 60, max: 20 },
    ],
  }) satisfies BetterAuthPlugin;
