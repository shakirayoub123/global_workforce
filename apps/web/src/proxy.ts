import { NextResponse, type NextRequest } from 'next/server';

// Better Auth's session cookie (with the __Secure- prefix over HTTPS).
const SESSION_COOKIES = ['better-auth.session_token', '__Secure-better-auth.session_token'];

/**
 * Fast, optimistic redirects based only on whether a session cookie exists.
 * The real check is GET /api/v1/me in the (app) layout, which also handles expired sessions.
 * Signed-in visitors on /login are sent on by the (auth) layout, which checks the real session
 * (redirecting here on a stale cookie would loop between /login and /dashboard).
 */
export function proxy(request: NextRequest) {
  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  const { pathname } = request.nextUrl;
  const isAuthPage = pathname === '/login' || pathname === '/signup';

  if (!hasSession && !isAuthPage) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Pages only: not the API proxy, Next internals or static files.
  matcher: ['/((?!api/|_next/|favicon.ico|.*\.[a-zA-Z0-9]+$).*)'],
};
