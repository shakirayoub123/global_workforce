import { createApiClient } from '@workforce/api-client';

/**
 * API client for client components: same-origin `/api/v1/*`, proxied to the API by
 * the rewrite in next.config.ts, so the session cookie is sent automatically.
 * Server components use `getServerApi()` from `@/lib/api-server` instead.
 */
export const api = createApiClient({ baseUrl: '' });
