import { accounts, newId, sessions, users, verifications } from '@workforce/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { bearer } from 'better-auth/plugins/bearer';
import { db } from './db.ts';
import { pinLogin } from '../modules/pin-login/plugin.ts';
import { workerLink } from '../modules/worker-sign-in-links/plugin.ts';
import { env } from './env.ts';

/** Where Better Auth's own endpoints are mounted (sign-up, sign-in, sign-out, get-session...). */
export const AUTH_BASE_PATH = '/api/v1/auth';

/**
 * Better Auth. Runs as the connection user (system work: no tenant yet at sign-in).
 * Web uses the session cookie; mobile sends `Authorization: Bearer <token>`
 * (the token comes back in the `set-auth-token` header on sign-in).
 */
export const auth = betterAuth({
  baseURL: env.API_URL,
  basePath: AUTH_BASE_PATH,
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: [env.APP_URL],
  database: drizzleAdapter(db, {
    provider: 'pg',
    usePlural: true,
    schema: { users, sessions, accounts, verifications },
  }),
  emailAndPassword: {
    enabled: true,
    // No email service yet: verification is switched on when email sending exists.
    requireEmailVerification: false,
  },
  // pinLogin: workers sign in with company code + employee code + PIN.
  plugins: [bearer(), pinLogin(), workerLink()],
  advanced: {
    // Ids are UUIDv7 columns, like every other table.
    database: { generateId: () => newId() },
  },
  telemetry: { enabled: false },
});

export type AuthUser = typeof auth.$Infer.Session.user;
export type AuthSession = typeof auth.$Infer.Session.session;
