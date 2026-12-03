import { createApiClient } from '@workforce/api-client';

/** The one way the web app talks to the backend. No business logic here. */
export const api = createApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787',
});
