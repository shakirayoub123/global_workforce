import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createLocalStorage, isSafeKey, presignS3Url } from './storage.ts';

describe('presignS3Url', () => {
  // AWS's published example: "Authenticating Requests: Using Query Parameters (AWS Signature Version 4)".
  it('matches the AWS Signature V4 presigned GET example', () => {
    const url = presignS3Url({
      method: 'GET',
      url: 'https://examplebucket.s3.amazonaws.com/test.txt',
      region: 'us-east-1',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      expiresInSeconds: 86400,
      now: new Date('2013-05-24T00:00:00Z'),
    });
    expect(url).toBe(
      'https://examplebucket.s3.amazonaws.com/test.txt' +
        '?X-Amz-Algorithm=AWS4-HMAC-SHA256' +
        '&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request' +
        '&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host' +
        '&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
    );
  });

  it('signs extra query parameters in sorted order', () => {
    const url = presignS3Url({
      method: 'GET',
      url: 'http://localhost:9000/bucket/a/b.pdf',
      region: 'us-east-1',
      accessKeyId: 'key',
      secretAccessKey: 'secret',
      expiresInSeconds: 60,
      now: new Date('2026-12-09T00:00:00Z'),
      query: { 'response-content-disposition': "inline; filename*=UTF-8''a b.pdf" },
    });
    const query = new URL(url).searchParams;
    expect(query.get('response-content-disposition')).toBe("inline; filename*=UTF-8''a b.pdf");
    expect([...query.keys()].at(-2)).toBe('response-content-disposition');
    expect(query.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('isSafeKey', () => {
  it('accepts generated keys and refuses traversal', () => {
    expect(isSafeKey('companies/0193/worker-documents/2026/12/0193.pdf')).toBe(true);
    expect(isSafeKey('../etc/passwd')).toBe(false);
    expect(isSafeKey('a/../b')).toBe(false);
    expect(isSafeKey('/abs')).toBe(false);
    expect(isSafeKey('a//b')).toBe(false);
    expect(isSafeKey('A/B')).toBe(false);
  });
});

describe('local storage driver', () => {
  const dirs: string[] = [];
  afterAll(async () => {
    await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
  });

  async function make() {
    const root = await mkdtemp(join(tmpdir(), 'wf-storage-'));
    dirs.push(root);
    return createLocalStorage({ root, baseUrl: 'http://api.test', secret: 'x'.repeat(32) });
  }

  it('signs URLs that verify only for their own method and key', async () => {
    const store = await make();
    const put = new URL(store.presignPut('a/b.pdf', 60).url);
    expect(put.pathname).toBe('/api/v1/storage/local');
    expect(store.verify('PUT', put.searchParams)).toBe(true);
    expect(store.verify('GET', put.searchParams)).toBe(false);

    const tampered = new URLSearchParams(put.searchParams);
    tampered.set('key', 'a/c.pdf');
    expect(store.verify('PUT', tampered)).toBe(false);

    const get = new URL(store.presignGet('a/b.pdf', 60, 'Aadhaar card.pdf').url);
    expect(store.verify('GET', get.searchParams)).toBe(true);
    const renamed = new URLSearchParams(get.searchParams);
    renamed.set('name', 'other.pdf');
    expect(store.verify('GET', renamed)).toBe(false);
  });

  it('refuses expired URLs', async () => {
    const store = await make();
    const url = new URL(store.presignPut('a/b.pdf', -1).url);
    expect(store.verify('PUT', url.searchParams)).toBe(false);
  });

  it('writes, stats and reads a file', async () => {
    const store = await make();
    expect(await store.stat('a/b.pdf')).toBeNull();
    await store.write('a/b.pdf', new TextEncoder().encode('%PDF-1.7'), 'application/pdf');
    expect(await store.stat('a/b.pdf')).toEqual({ size: 8, contentType: 'application/pdf' });
    const file = await store.read('a/b.pdf');
    expect(new TextDecoder().decode(file!.body)).toBe('%PDF-1.7');
  });
});
