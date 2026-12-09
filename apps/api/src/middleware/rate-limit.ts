import { createMiddleware } from 'hono/factory';
import type { AuthedEnv } from '../lib/create-router.ts';
import { env } from '../lib/env.ts';
import { ApiError, ErrorCode } from '../lib/errors.ts';

type Window = { count: number; resetAt: number };

/**
 * Fixed-window rate limit per signed-in user (plan §10), for use after `requireAuth`:
 *   middleware: [requireRole('worker'), rateLimit({ name: 'attendance', limit: 30, windowMs: 60_000 })]
 * Over the limit: 429 RATE_LIMITED with Retry-After. Keyed by user, not IP, because every
 * browser request arrives through the web app's proxy.
 *
 * Counts live in this process's memory, like Better Auth's own limits (D-072): enough for
 * one API instance. Moving them to Valkey is the follow-up when the API runs on several.
 * Off under NODE_ENV=test unless `enabled` says otherwise, so tests can call freely.
 */
export function rateLimit(options: {
  name: string;
  limit: number;
  windowMs: number;
  enabled?: boolean;
}) {
  const enabled = options.enabled ?? env.NODE_ENV !== 'test';
  const windows = new Map<string, Window>();
  let nextSweep = Date.now() + options.windowMs;

  return createMiddleware<AuthedEnv>(async (c, next) => {
    if (!enabled) return next();
    const now = Date.now();
    if (now > nextSweep) {
      for (const [key, w] of windows) if (w.resetAt <= now) windows.delete(key);
      nextSweep = now + options.windowMs;
    }
    const key = `${options.name}:${c.var.user.id}`;
    let w = windows.get(key);
    if (!w || w.resetAt <= now) {
      w = { count: 0, resetAt: now + options.windowMs };
      windows.set(key, w);
    }
    w.count += 1;
    if (w.count > options.limit) {
      c.header('Retry-After', String(Math.ceil((w.resetAt - now) / 1000)));
      throw new ApiError(
        429,
        ErrorCode.RATE_LIMITED,
        'Too many requests. Wait a minute and try again.',
      );
    }
    await next();
  });
}
