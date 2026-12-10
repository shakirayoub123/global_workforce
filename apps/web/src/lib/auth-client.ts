/**
 * Browser calls to Better Auth's endpoints on the API (via the same-origin rewrite).
 * They aren't in the OpenAPI document, so they use fetch directly. Errors are `{ code, message }`.
 */
export type AuthResult = { ok: true } | { ok: false; code: string; message: string };

async function post(path: string, body: unknown): Promise<AuthResult> {
  try {
    const res = await fetch(`/api/v1/auth/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true };
    const error = (await res.json().catch(() => null)) as {
      code?: string;
      message?: string;
    } | null;
    return {
      ok: false,
      code: error?.code ?? 'UNKNOWN',
      message: error?.message ?? 'Something went wrong. Please try again.',
    };
  } catch {
    return {
      ok: false,
      code: 'NETWORK',
      message: "Can't reach the server. Check your connection.",
    };
  }
}

export const signIn = (email: string, password: string) =>
  post('sign-in/email', { email, password });

export const signUp = (name: string, email: string, password: string) =>
  post('sign-up/email', { name, email, password });

export const signOut = () => post('sign-out', {});

/** Worker sign-in: company code + employee code + PIN (POST /api/v1/auth/pin-login). */
export const pinSignIn = (companyCode: string, employeeCode: string, pin: string) =>
  post('pin-login', { companyCode, employeeCode, pin });
