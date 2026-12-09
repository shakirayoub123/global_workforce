import { describe, expect, it } from 'vitest';
import { createRouter, type AuthedEnv } from '../lib/create-router.ts';
import { errorHandler } from './error-handler.ts';
import { rateLimit } from './rate-limit.ts';

function appFor(limit: number) {
  const app = createRouter<AuthedEnv>();
  app.use('*', async (c, next) => {
    // Stand-in for requireAuth: the user comes from a test header.
    c.set('user', { id: c.req.header('x-user') ?? 'u1' } as AuthedEnv['Variables']['user']);
    await next();
  });
  app.get('/', rateLimit({ name: 't', limit, windowMs: 60_000, enabled: true }), (c) =>
    c.text('ok'),
  );
  // errorHandler is typed for the app's base env; it doesn't read the user.
  app.onError((err, c) => errorHandler(err, c as unknown as Parameters<typeof errorHandler>[1]));
  return app;
}

describe('rateLimit', () => {
  it('allows up to the limit per user, then 429 with Retry-After', async () => {
    const app = appFor(2);
    expect((await app.request('/')).status).toBe(200);
    expect((await app.request('/')).status).toBe(200);
    const third = await app.request('/');
    expect(third.status).toBe(429);
    expect(Number(third.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(((await third.json()) as { code: string }).code).toBe('RATE_LIMITED');
    // Another user has their own count.
    expect((await app.request('/', { headers: { 'x-user': 'u2' } })).status).toBe(200);
  });
});
