import createClient, { type ClientOptions } from 'openapi-fetch';
import type { paths } from './schema.ts';

export type { components, paths } from './schema.ts';

/**
 * Typed client for the Workforce API, generated from its OpenAPI document.
 * Works in Next.js (server and browser) and React Native/Expo.
 *
 * @example
 * const api = createApiClient({ baseUrl: 'http://localhost:8787' });
 * const { data, error } = await api.GET('/api/v1/health');
 */
export function createApiClient(options: ClientOptions = {}) {
  return createClient<paths>(options);
}

export type ApiClient = ReturnType<typeof createApiClient>;
