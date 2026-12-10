/**
 * Which company the user is working in. Remembered in a cookie so server pages
 * know it; the API still checks membership on every request (X-Company-Id).
 * Safe to import from client and server code.
 */
export const COMPANY_COOKIE = 'wf_company';

type MembershipLike = { companyId: string; status: string };

/** The remembered company if the user is still active in it, else their first active one. */
export function pickMembership<M extends MembershipLike>(
  memberships: M[],
  rememberedCompanyId: string | undefined,
): M | undefined {
  const active = memberships.filter((m) => m.status === 'active');
  return active.find((m) => m.companyId === rememberedCompanyId) ?? active[0];
}

/** Remember the chosen company for a year (client only). */
export function rememberCompany(companyId: string) {
  document.cookie = `${COMPANY_COOKIE}=${encodeURIComponent(companyId)}; path=/; max-age=31536000; samesite=lax`;
}
