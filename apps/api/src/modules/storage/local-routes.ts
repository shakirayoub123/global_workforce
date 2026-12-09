/**
 * Upload and download endpoint for the local storage driver (development and tests).
 * Plays the part R2 plays in production: the client PUTs or GETs the presigned URL it
 * got from the API. Not part of the OpenAPI document, because clients only ever follow
 * URLs the API hands out, and production never mounts it.
 */
import { UPLOAD_MAX_BYTES, type ErrorResponse } from '@workforce/validators';
import { Hono } from 'hono';
import type { LocalStorage } from '../../lib/storage.ts';

export function localStorageRoutes(store: LocalStorage) {
  const routes = new Hono();

  const denied = { code: 'FORBIDDEN', message: 'Invalid or expired link' } satisfies ErrorResponse;

  routes.put('/', async (c) => {
    const query = new URL(c.req.url).searchParams;
    if (!store.verify('PUT', query)) return c.json(denied, 403);
    if (Number(c.req.header('content-length') ?? '0') > UPLOAD_MAX_BYTES) {
      return c.json(
        { code: 'FILE_TOO_LARGE', message: 'File is too large' } satisfies ErrorResponse,
        413,
      );
    }
    const body = new Uint8Array(await c.req.arrayBuffer());
    if (body.byteLength > UPLOAD_MAX_BYTES) {
      return c.json(
        { code: 'FILE_TOO_LARGE', message: 'File is too large' } satisfies ErrorResponse,
        413,
      );
    }
    await store.write(query.get('key')!, body, c.req.header('content-type') ?? null);
    return c.body(null, 200);
  });

  routes.get('/', async (c) => {
    const query = new URL(c.req.url).searchParams;
    if (!store.verify('GET', query)) return c.json(denied, 403);
    const file = await store.read(query.get('key')!);
    if (!file)
      return c.json({ code: 'NOT_FOUND', message: 'File not found' } satisfies ErrorResponse, 404);
    const name = query.get('name');
    return c.body(file.body, 200, {
      'Content-Type': file.contentType ?? 'application/octet-stream',
      ...(name
        ? { 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(name)}` }
        : {}),
      // Uploaded files are served from the API's origin here: never let one run as a page.
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
  });

  return routes;
}
