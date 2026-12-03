import { errorResponseSchema } from '@workforce/validators';

const errorContent = { 'application/json': { schema: errorResponseSchema } };

/**
 * Standard error responses for a route's OpenAPI definition, so the spec (and the
 * generated client) know every error is `{ code, message, details? }`.
 *
 * @example responses: { 200: {...}, ...errorResponses(400, 404) }
 */
export function errorResponses(...statuses: Array<400 | 401 | 403 | 404 | 409 | 410 | 422 | 429>) {
  const responses: Record<number, { description: string; content: typeof errorContent }> = {
    500: { description: 'Unexpected server error', content: errorContent },
  };
  for (const status of statuses) {
    responses[status] = { description: descriptions[status], content: errorContent };
  }
  return responses;
}

const descriptions = {
  400: 'Invalid request (code VALIDATION_ERROR for schema failures)',
  401: 'Not signed in',
  403: 'Not allowed',
  404: 'Not found',
  409: 'Conflict',
  410: 'No longer available (e.g. an expired or used link)',
  422: 'Request is valid but breaks a business rule',
  429: 'Too many requests',
} as const;
