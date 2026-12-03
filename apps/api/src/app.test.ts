import { errorResponseSchema, healthResponseSchema } from '@workforce/validators';
import { describe, expect, it } from 'vitest';
import { app, openApiConfig } from './app.ts';

describe('GET /api/v1/health', () => {
  it('returns ok with an ISO timestamp', async () => {
    const res = await app.request('/api/v1/health');
    expect(res.status).toBe(200);
    const body = healthResponseSchema.parse(await res.json());
    expect(body.status).toBe('ok');
  });

  it('sets a request id header', async () => {
    const res = await app.request('/api/v1/health');
    expect(res.headers.get('X-Request-Id')).toBeTruthy();
  });

  it('allows the web app origin via CORS', async () => {
    const res = await app.request('/api/v1/health', {
      headers: { Origin: 'http://localhost:3000' },
    });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:3000');
  });
});

describe('errors', () => {
  it('returns the standard error shape for unknown routes', async () => {
    const res = await app.request('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    const body = errorResponseSchema.parse(await res.json());
    expect(body.code).toBe('NOT_FOUND');
  });
});

describe('OpenAPI document', () => {
  it('documents the health route and the shared schemas', () => {
    const doc = app.getOpenAPI31Document(openApiConfig);
    expect(doc.paths?.['/api/v1/health']?.get).toBeDefined();
    expect(doc.components?.schemas?.['HealthResponse']).toBeDefined();
    expect(doc.components?.schemas?.['ErrorResponse']).toBeDefined();
  });

  it('is served at /api/v1/openapi.json', async () => {
    const res = await app.request('/api/v1/openapi.json');
    expect(res.status).toBe(200);
  });
});
