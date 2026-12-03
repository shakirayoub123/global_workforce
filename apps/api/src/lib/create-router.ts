import { OpenAPIHono } from '@hono/zod-openapi';
import type { ErrorResponse } from '@workforce/validators';
import type { RequestIdVariables } from 'hono/request-id';
import { ErrorCode } from './errors.ts';

export type AppEnv = { Variables: RequestIdVariables };

/**
 * Create a router for the app or a module. Request validation failures
 * (params, query, body) return 400 `{ code: "VALIDATION_ERROR", message, details: issues[] }`.
 */
export function createRouter() {
  return new OpenAPIHono<AppEnv>({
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
