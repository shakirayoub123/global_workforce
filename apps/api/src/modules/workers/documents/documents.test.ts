import {
  companies,
  documents,
  eq,
  inArray,
  memberships,
  newId,
  leaveTypes,
  shifts,
  users,
  workerProfiles,
} from '@workforce/db';
import {
  createCompanyResponseSchema,
  createUploadResponseSchema,
  errorResponseSchema,
  memberSchema,
  signedUrlResponseSchema,
  TENANT_HEADER,
  workerDocumentListResponseSchema,
  workerDocumentSchema,
} from '@workforce/validators';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../../app.ts';
import { db, pool } from '../../../lib/db.ts';
import { documentStatus } from './service.ts';

const json = { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' };
const PDF = new TextEncoder().encode('%PDF-1.7\n% test document\n');

describe('documentStatus', () => {
  it('classifies expiry dates against today', () => {
    expect(documentStatus(null, '2026-12-09')).toBe('none');
    expect(documentStatus('2026-12-08', '2026-12-09')).toBe('expired');
    expect(documentStatus('2026-12-09', '2026-12-09')).toBe('expiring_soon');
    expect(documentStatus('2027-01-08', '2026-12-09')).toBe('expiring_soon');
    expect(documentStatus('2027-01-09', '2026-12-09')).toBe('valid');
  });
});

describe('POST /api/v1/uploads without a session', () => {
  it('returns 401', async () => {
    const res = await app.request('/api/v1/uploads', {
      method: 'POST',
      headers: { ...json, [TENANT_HEADER]: newId() },
      body: JSON.stringify({
        purpose: 'worker_document',
        contentType: 'application/pdf',
        size: 10,
      }),
    });
    expect(res.status).toBe(401);
  });
});

/** The upload URL is absolute (API_URL); app.request only needs the path and query. */
const pathOf = (url: string) => {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
};

// Integration: needs a migrated database in DATABASE_URL, and STORAGE_DRIVER=local (the default).
describe.skipIf(!process.env.DATABASE_URL || process.env.STORAGE_DRIVER === 's3')(
  'worker documents',
  () => {
    const run = newId().slice(-8);
    type Person = { email: string; userId: string; auth: Record<string, string> };
    const admin: Person = { email: `d-admin-${run}@example.test`, userId: '', auth: {} };
    const manager: Person = { email: `d-manager-${run}@example.test`, userId: '', auth: {} };
    const outsider: Person = { email: `d-outsider-${run}@example.test`, userId: '', auth: {} };
    const companyIds: string[] = [];
    let companyId = '';
    let otherCompanyId = '';
    let workerId = '';

    async function signUp(p: Person, name: string) {
      const res = await app.request('/api/v1/auth/sign-up/email', {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ name, email: p.email, password: 'correct horse battery' }),
      });
      expect(res.status).toBe(200);
      p.auth = { Authorization: `Bearer ${res.headers.get('set-auth-token')}` };
      const [user] = await db.select().from(users).where(eq(users.email, p.email));
      p.userId = user!.id;
    }

    async function createCompany(p: Person, name: string) {
      const res = await app.request('/api/v1/companies', {
        method: 'POST',
        headers: { ...json, ...p.auth },
        body: JSON.stringify({ name }),
      });
      expect(res.status).toBe(201);
      const body = createCompanyResponseSchema.parse(await res.json());
      companyIds.push(body.company.id);
      return body.company.id;
    }

    const call = (p: Person, path: string, init: RequestInit = {}, company = companyId) =>
      app.request(`/api/v1${path}`, {
        ...init,
        headers: { ...json, ...p.auth, [TENANT_HEADER]: company, ...init.headers },
      });
    const errorCode = async (res: Response) => errorResponseSchema.parse(await res.json()).code;

    /** Get an upload URL and PUT the bytes, as a browser would. Returns the key. */
    async function upload(
      p: Person,
      body: Uint8Array = PDF,
      contentType = 'application/pdf',
      company = companyId,
    ) {
      const res = await call(
        p,
        '/uploads',
        {
          method: 'POST',
          body: JSON.stringify({ purpose: 'worker_document', contentType, size: body.byteLength }),
        },
        company,
      );
      expect(res.status).toBe(201);
      const target = createUploadResponseSchema.parse(await res.json());
      const put = await app.request(pathOf(target.uploadUrl), {
        method: target.method,
        headers: target.headers,
        body,
      });
      expect(put.status).toBe(200);
      return target.key;
    }

    const attach = (p: Person, body: Record<string, unknown>, worker = workerId) =>
      call(p, `/workers/${worker}/documents`, { method: 'POST', body: JSON.stringify(body) });

    beforeAll(async () => {
      await signUp(admin, 'Divya Admin');
      await signUp(manager, 'Dev Manager');
      await signUp(outsider, 'Dina Outsider');
      companyId = await createCompany(admin, `Docs Co ${run}`);
      otherCompanyId = await createCompany(outsider, `Other Docs Co ${run}`);
      // System setup: a manager in the admin's company.
      await db.insert(memberships).values({ companyId, userId: manager.userId, role: 'manager' });

      const res = await call(admin, '/members/workers', {
        method: 'POST',
        body: JSON.stringify({ name: 'Dinesh Worker', employeeCode: `D-${run}`, pin: '4826' }),
      });
      expect(res.status).toBe(201);
      workerId = memberSchema.parse(await res.json()).id;
    });

    afterAll(async () => {
      if (companyIds.length) {
        const workerUsers = await db
          .select({ userId: memberships.userId })
          .from(memberships)
          .where(inArray(memberships.companyId, companyIds));
        await db.delete(documents).where(inArray(documents.companyId, companyIds));
        await db.delete(workerProfiles).where(inArray(workerProfiles.companyId, companyIds));
        await db.delete(memberships).where(inArray(memberships.companyId, companyIds));
        await db.delete(shifts).where(inArray(shifts.companyId, companyIds));
        await db.delete(leaveTypes).where(inArray(leaveTypes.companyId, companyIds));
        await db.delete(companies).where(inArray(companies.id, companyIds));
        const ids = [admin, manager, outsider].map((p) => p.userId);
        ids.push(...workerUsers.map((w) => w.userId));
        await db.delete(users).where(inArray(users.id, ids.filter(Boolean)));
      }
      await pool.end();
    });

    it('lets an admin upload, attach, list, view and remove a document', async () => {
      const key = await upload(admin);
      expect(key.startsWith(`companies/${companyId}/worker-documents/`)).toBe(true);

      const created = await attach(admin, {
        type: 'aadhaar',
        fileKey: key,
        fileName: 'Aadhaar card.pdf',
        expiresOn: null,
      });
      expect(created.status).toBe(201);
      const doc = workerDocumentSchema.parse(await created.json());
      expect(doc).toMatchObject({
        workerId,
        type: 'aadhaar',
        fileName: 'Aadhaar card.pdf',
        contentType: 'application/pdf',
        sizeBytes: PDF.byteLength,
        status: 'none',
        uploadedByName: 'Divya Admin',
      });

      const list = await call(manager, `/workers/${workerId}/documents`);
      expect(list.status).toBe(200);
      const items = workerDocumentListResponseSchema.parse(await list.json()).items;
      expect(items.map((d) => d.id)).toEqual([doc.id]);

      const link = await call(manager, `/workers/${workerId}/documents/${doc.id}/url`);
      expect(link.status).toBe(200);
      const { url } = signedUrlResponseSchema.parse(await link.json());
      const file = await app.request(pathOf(url));
      expect(file.status).toBe(200);
      expect(file.headers.get('content-type')).toBe('application/pdf');
      expect(file.headers.get('content-disposition')).toContain('Aadhaar%20card.pdf');
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF);

      const removed = await call(admin, `/workers/${workerId}/documents/${doc.id}`, {
        method: 'DELETE',
      });
      expect(removed.status).toBe(204);
      const after = await call(admin, `/workers/${workerId}/documents`);
      expect(workerDocumentListResponseSchema.parse(await after.json()).items).toEqual([]);
    });

    it('marks documents expiring soon or expired', async () => {
      const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
      const res = await attach(admin, {
        type: 'driving_licence',
        fileKey: await upload(admin),
        fileName: 'DL.pdf',
        expiresOn: soon,
      });
      expect(workerDocumentSchema.parse(await res.json()).status).toBe('expiring_soon');

      const past = await attach(admin, {
        type: 'other',
        label: 'Old pass',
        fileKey: await upload(admin),
        fileName: 'pass.pdf',
        expiresOn: '2020-01-01',
      });
      expect(workerDocumentSchema.parse(await past.json())).toMatchObject({
        status: 'expired',
        label: 'Old pass',
      });
    });

    it('requires a name for type "other"', async () => {
      const res = await attach(admin, {
        type: 'other',
        fileKey: await upload(admin),
        fileName: 'x.pdf',
      });
      expect(res.status).toBe(400);
    });

    it('lets only admins upload and attach', async () => {
      const res = await call(manager, '/uploads', {
        method: 'POST',
        body: JSON.stringify({
          purpose: 'worker_document',
          contentType: 'application/pdf',
          size: 10,
        }),
      });
      expect(res.status).toBe(403);
      const attachRes = await attach(manager, {
        type: 'pan',
        fileKey: await upload(admin),
        fileName: 'pan.pdf',
      });
      expect(attachRes.status).toBe(403);
    });

    it('refuses keys that were not uploaded, belong to another company, or are reused', async () => {
      const missing = await attach(admin, {
        type: 'pan',
        fileKey: `companies/${companyId}/worker-documents/2026/12/${newId()}.pdf`,
        fileName: 'pan.pdf',
      });
      expect(missing.status).toBe(422);
      expect(await errorCode(missing)).toBe('FILE_NOT_UPLOADED');

      const foreignKey = await upload(outsider, PDF, 'application/pdf', otherCompanyId);
      const foreign = await attach(admin, {
        type: 'pan',
        fileKey: foreignKey,
        fileName: 'pan.pdf',
      });
      expect(foreign.status).toBe(422);
      expect(await errorCode(foreign)).toBe('INVALID_FILE_KEY');

      const traversal = await attach(admin, {
        type: 'pan',
        fileKey: `companies/${companyId}/worker-documents/../../x.pdf`,
        fileName: 'pan.pdf',
      });
      expect(await errorCode(traversal)).toBe('INVALID_FILE_KEY');

      const key = await upload(admin);
      expect((await attach(admin, { type: 'pan', fileKey: key, fileName: 'a.pdf' })).status).toBe(
        201,
      );
      const again = await attach(admin, { type: 'pan', fileKey: key, fileName: 'b.pdf' });
      expect(again.status).toBe(409);
      expect(await errorCode(again)).toBe('FILE_ALREADY_USED');
    });

    it('refuses a stored file whose type is not allowed', async () => {
      // A PDF upload URL, but the client sends HTML: the stored type is what counts.
      const res = await call(admin, '/uploads', {
        method: 'POST',
        body: JSON.stringify({
          purpose: 'worker_document',
          contentType: 'application/pdf',
          size: 5,
        }),
      });
      const target = createUploadResponseSchema.parse(await res.json());
      await app.request(pathOf(target.uploadUrl), {
        method: 'PUT',
        headers: { 'Content-Type': 'text/html' },
        body: '<b>x</b>',
      });
      const bad = await attach(admin, { type: 'pan', fileKey: target.key, fileName: 'x.pdf' });
      expect(bad.status).toBe(422);
      expect(await errorCode(bad)).toBe('UNSUPPORTED_FILE_TYPE');
    });

    it('rejects tampered storage links', async () => {
      const res = await call(admin, '/uploads', {
        method: 'POST',
        body: JSON.stringify({
          purpose: 'worker_document',
          contentType: 'application/pdf',
          size: 5,
        }),
      });
      const target = createUploadResponseSchema.parse(await res.json());
      const url = new URL(target.uploadUrl);
      url.searchParams.set('key', `companies/${otherCompanyId}/worker-documents/x.pdf`);
      const put = await app.request(pathOf(url.toString()), { method: 'PUT', body: PDF });
      expect(put.status).toBe(403);
    });

    it("hides another company's workers", async () => {
      const res = await call(outsider, `/workers/${workerId}/documents`, {}, otherCompanyId);
      expect(res.status).toBe(404);
    });
  },
);
