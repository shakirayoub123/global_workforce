import { NextResponse, type NextRequest } from 'next/server';

// Better Auth's session cookie (with the __Secure- prefix over HTTPS).
const SESSION_COOKIES = ['better-auth.session_token', '__Secure-better-auth.session_token'];
const WORKER_COOKIE = 'wf_worker';
const apiUrl = process.env.API_URL ?? 'http://localhost:8787';

/**
 * Fast, optimistic redirects based on which session cookies are present.
 * The real session check is `GET /api/v1/me` in each page, which also handles
 * expired sessions. Signed-in visitors on `/login` are sent on by the `(auth)`
 * layout, which checks the real session (redirecting here on a stale cookie
 * would loop between `/login` and `/dashboard`).
 *
 * Magic-link opening (plan §8): hits `/worker?wl=<token>`. We consume the
 * token here, forward the `Set-Cookie: wf_worker=...` from the API through to
 * the browser, and redirect to the clean `/worker` URL.
 */
export async function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  // 1) Magic-link consume: /worker?wl=<token>
  if (pathname === '/worker' && searchParams.has('wl')) {
    const token = searchParams.get('wl')!;
    try {
      const apiResponse = await fetch(`${apiUrl}/api/v1/auth/worker-link/consume`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (apiResponse.ok) {
        const next = NextResponse.redirect(new URL('/worker', request.url));
        // Forward every Set-Cookie from the API (there's usually one: wf_worker).
        const setCookie =
          typeof apiResponse.headers.getSetCookie === 'function'
            ? apiResponse.headers.getSetCookie()
            : ([apiResponse.headers.get('set-cookie')].filter(Boolean) as string[]);
        for (const cookie of setCookie) next.headers.append('set-cookie', cookie);
        return next;
      }
    } catch {
      /* fall through to the invalid-link redirect below */
    }
    return NextResponse.redirect(new URL('/w/login?link=invalid', request.url));
  }

  const hasAdminSession = SESSION_COOKIES.some((n) => request.cookies.has(n));
  const hasWorkerSession = request.cookies.has(WORKER_COOKIE);

  // 2) Public pages work signed-out.
  const isPublicPage =
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/w/login' ||
    pathname.startsWith('/invite/');
  if (isPublicPage) return NextResponse.next();

  // 3) Worker screens accept either session (magic link OR PIN-login).
  const isWorkerScreen = pathname === '/worker' || pathname.startsWith('/worker/');
  if (isWorkerScreen) {
    if (hasAdminSession || hasWorkerSession) return NextResponse.next();
    return NextResponse.redirect(new URL('/w/login', request.url));
  }

  // 4) Everything else needs the admin session.
  if (!hasAdminSession) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Pages only: not the API proxy, Next internals or static files.
  matcher: ['/((?!api/|_next/|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)'],
};
