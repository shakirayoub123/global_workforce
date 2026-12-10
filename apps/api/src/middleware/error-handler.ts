import type { ErrorResponse } from '@workforce/validators';
import type { ErrorHandler, NotFoundHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { AppEnv } from '../lib/create-router.ts';
import { ApiError, ErrorCode, codeForStatus } from '../lib/errors.ts';

/** Every unhandled error becomes `{ code, message, details? }`. Internal details are never leaked. */
export const errorHandler: ErrorHandler<AppEnv> = (err, c) => {
  if (err instanceof ApiError) {
    return c.json<ErrorResponse>(err.toBody(), err.status);
  }

  if (err instanceof HTTPException) {
    return c.json<ErrorResponse>(
      { code: codeForStatus(err.status), message: err.message || 'Request failed' },
      err.status,
    );
  }

  console.error(`[${c.get('requestId')}]`, err);
  return c.json<ErrorResponse>(
    { code: ErrorCode.INTERNAL_ERROR, message: 'Something went wrong' },
    500,
  );
};

export const notFoundHandler: NotFoundHandler<AppEnv> = (c) =>
  c.json<ErrorResponse>({ code: ErrorCode.NOT_FOUND, message: 'Route not found' }, 404);
