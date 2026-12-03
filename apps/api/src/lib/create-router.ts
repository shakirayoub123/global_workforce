import { OpenAPIHono } from '@hono/zod-openapi';
import type { ErrorResponse } from '@workforce/validators';
import type { RequestIdVariables } from 'hono/request-id';
import type { AuthSession, AuthUser } from './auth.ts';
import { ErrorCode } from './errors.ts';
import type { Tenant } from './tenant.ts';

export type AppEnv = { Variables: RequestIdVariables };

/** Env for routers behind `requireAuth`: the signed-in user and session are always set. */
export type AuthedEnv = {
  Variables: RequestIdVariables & { user: AuthUser; session: AuthSession };
};

/** Env for company-scoped routers (`requireAuth` then `requireTenant`): `c.var.tenant` is set too. */
export type TenantEnv = {
  Variables: AuthedEnv['Variables'] & { tenant: Tenant };
};

/**
 * Create a router for the app or a module. Request validation failures
 * (params, query, body) return 400 `{ code: "VALIDATION_ERROR", message, details: issues[] }`.
 * Modules behind `requireAuth` use `createRouter<AuthedEnv>()`; company-scoped ones `createRouter<TenantEnv>()`.
 */
export function createRouter<E extends AppEnv = AppEnv>() {
  return new OpenAPIHono<E>({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json<ErrorResponse>(
          {
            code: ErrorCode.VALIDATION_ERROR,
            message: 'Request validation failed',
            details: result.error.issues,
          },
          400,
        );
      }
    },
  });
}
