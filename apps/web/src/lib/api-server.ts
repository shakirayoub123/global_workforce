import { createApiClient } from '@workforce/api-client';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { COMPANY_COOKIE, pickMembership } from './current-company';

// Server-only: imports next/headers. Never import this from a client component.

const apiUrl = process.env.API_URL ?? 'http://localhost:8787';

/** API client for server components, forwarding the visitor's cookies (their session). */
export async function getServerApi() {
  const cookieHeader = (await cookies()).toString();
  return createApiClient({
    baseUrl: apiUrl,
    headers: cookieHeader ? { cookie: cookieHeader } : {},
  });
}

/**
 * The signed-in user and their companies, or null when not signed in.
 * Cached per request, so the layout and pages can all call it.
 */
export const getMe = cache(async () => {
  const api = await getServerApi();
  const { data, response } = await api.GET('/api/v1/me', { cache: 'no-store' });
  if (response.status === 401) return null;
  if (!data) throw new Error(`GET /api/v1/me failed with ${response.status}`);
  return data;
});

export type Me = NonNullable<Awaited<ReturnType<typeof getMe>>>;

/**
 * The membership the user is working in: the company remembered in the
 * `wf_company` cookie (set by the company switcher), else their first active one.
 */
export const getCurrentMembership = cache(async () => {
  const me = await getMe();
  if (!me) return null;
  const remembered = (await cookies()).get(COMPANY_COOKIE)?.value;
  return pickMembership(me.memberships, remembered) ?? null;
});

export type CurrentMembership = NonNullable<Awaited<ReturnType<typeof getCurrentMembership>>>;
