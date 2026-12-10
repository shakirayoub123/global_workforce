import {
  attendanceEvents,
  attendanceRefusals,
  companies,
  eq,
  inArray,
  memberships,
  newId,
  projectMembers,
  projects,
  projectSites,
  leaveTypes,
  shifts,
  users,
  workerProfiles,
} from '@workforce/db';
import {
  attendanceEventSchema,
  attendanceLiveResponseSchema,
  attendanceSyncResponseSchema,
  createCompanyResponseSchema,
  createUploadResponseSchema,
  errorResponseSchema,
  memberSchema,
  myAttendanceResponseSchema,
  signedUrlResponseSchema,
  TENANT_HEADER,
} from '@workforce/validators';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../app.ts';
import { db, pool } from '../../lib/db.ts';
import { allowedDistanceM, formatDistance, workedMinutes } from './service.ts';

const json = { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' };
/** Smallest bytes that start like a JPEG; the server checks the stored type, not the pixels. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 0xff, 0xd9]);

describe('fence slack and distance text', () => {
  it('adds GPS accuracy to the 50 m tolerance, up to 100 m', () => {
    expect(allowedDistanceM(0)).toBe(50);
    expect(allowedDistanceM(8)).toBe(58);
    expect(allowedDistanceM(500)).toBe(150);
  });
  it('sums worked minutes, counting an open check-in up to now', () => {
    const at = (hhmm: string) => `2026-12-09T${hhmm}:00.000Z`;
    const events = [
      { type: 'check_in' as const, capturedAt: at('03:00') },
      { type: 'check_out' as const, capturedAt: at('07:30') },
      { type: 'check_in' as const, capturedAt: at('08:00') },
    ];
    expect(workedMinutes(events, new Date(at('09:15')))).toBe(270 + 75);
    expect(workedMinutes([], new Date())).toBe(0);
  });
  it('formats metres and kilometres', () => {
    expect(formatDistance(380)).toBe('380 m');
    expect(formatDistance(2400)).toBe('2.4 km');
  });
});

describe('POST /api/v1/attendance/check-in without a session', () => {
  it('returns 401', async () => {
    const res = await app.request('/api/v1/attendance/check-in', {
      method: 'POST',
      headers: { ...json, [TENANT_HEADER]: newId() },
      body: '{}',
    });
    expect(res.status).toBe(401);
  });
});

// Site: a 100 m circle in Mumbai. 0.0001° of latitude is about 11.1 m.
const CENTER = { lat: 19.076, lng: 72.8777 };
const NEAR_EDGE = { lat: CENTER.lat + 0.0013, lng: CENTER.lng }; // ~145 m from centre: 45 m past the edge
const FAR = { lat: CENTER.lat + 0.01, lng: CENTER.lng }; // ~1.1 km away

// Integration: needs a migrated database (with PostGIS) in DATABASE_URL.
describe.skipIf(!process.env.DATABASE_URL)('GPS attendance', () => {
  const run = newId().slice(-8);
  const adminEmail = `a-admin-${run}@example.test`;
  let adminUserId = '';
  let adminAuth: Record<string, string> = {};
  let workerAuth: Record<string, string> = {};
  let workerUserId = '';
  let companyId = '';
  let gpsProjectId = '';
  let regularProjectId = '';
  let unassignedProjectId = '';
  const employeeCode = `A-${run}`;

  const call = (auth: Record<string, string>, path: string, init: RequestInit = {}) =>
    app.request(`/api/v1${path}`, {
      ...init,
      headers: { ...json, ...auth, [TENANT_HEADER]: companyId },
    });
  const post = (auth: Record<string, string>, path: string, body: unknown) =>
    call(auth, path, { method: 'POST', body: JSON.stringify(body) });
  const errorCode = async (res: Response) => errorResponseSchema.parse(await res.json()).code;

  const event = (
    projectId: string,
    at: { lat: number; lng: number },
    accuracy = 8,
    capturedAt = new Date(),
  ) => ({
    clientId: newId(),
    projectId,
    capturedAt: capturedAt.toISOString(),
    location: { ...at, accuracy },
  });

  async function createProject(name: string, type: 'gps' | 'regular') {
    const res = await post(adminAuth, '/projects', { name, type });
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: string }).id;
  }

  async function addSite(projectId: string) {
    const res = await post(adminAuth, `/projects/${projectId}/sites`, {
      name: 'Main gate',
      circle: { center: [CENTER.lng, CENTER.lat], radiusM: 100 },
    });
    expect(res.status).toBe(201);
  }

  beforeAll(async () => {
    const signUp = await app.request('/api/v1/auth/sign-up/email', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        name: 'Anil Admin',
        email: adminEmail,
        password: 'correct horse battery',
      }),
    });
    expect(signUp.status).toBe(200);
    adminAuth = { Authorization: `Bearer ${signUp.headers.get('set-auth-token')}` };
    adminUserId = (await db.select().from(users).where(eq(users.email, adminEmail)))[0]!.id;

    const company = await app.request('/api/v1/companies', {
      method: 'POST',
      headers: { ...json, ...adminAuth },
      body: JSON.stringify({ name: `Attendance Co ${run}` }),
    });
    const created = createCompanyResponseSchema.parse(await company.json());
    companyId = created.company.id;

    const worker = await post(adminAuth, '/members/workers', {
      name: 'Arun Worker',
      employeeCode,
      pin: '4826',
    });
    expect(worker.status).toBe(201);
    const workerId = memberSchema.parse(await worker.json()).id;

    gpsProjectId = await createProject('Tower A', 'gps');
    regularProjectId = await createProject('Head office', 'regular');
    unassignedProjectId = await createProject('Tower B', 'gps');
    await addSite(gpsProjectId);
    await addSite(unassignedProjectId);
    for (const projectId of [gpsProjectId, regularProjectId]) {
      const res = await post(adminAuth, `/projects/${projectId}/members`, {
        membershipId: workerId,
      });
      expect(res.status).toBe(201);
    }

    const login = await app.request('/api/v1/auth/pin-login', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ companyCode: created.company.slug, employeeCode, pin: '4826' }),
    });
    expect(login.status).toBe(200);
    workerAuth = { Authorization: `Bearer ${login.headers.get('set-auth-token')}` };
    const [workerRow] = await db
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(eq(memberships.id, workerId));
    workerUserId = workerRow!.userId;
  });

  afterAll(async () => {
    if (companyId) {
      const people = await db
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(eq(memberships.companyId, companyId));
      await db.delete(attendanceEvents).where(eq(attendanceEvents.companyId, companyId));
      await db.delete(attendanceRefusals).where(eq(attendanceRefusals.companyId, companyId));
      await db.delete(projectMembers).where(eq(projectMembers.companyId, companyId));
      await db.delete(projectSites).where(eq(projectSites.companyId, companyId));
      await db.delete(projects).where(eq(projects.companyId, companyId));
      await db.delete(workerProfiles).where(eq(workerProfiles.companyId, companyId));
      await db.delete(memberships).where(eq(memberships.companyId, companyId));
      await db.delete(shifts).where(eq(shifts.companyId, companyId));
      await db.delete(leaveTypes).where(eq(leaveTypes.companyId, companyId));
      await db.delete(companies).where(eq(companies.id, companyId));
      const ids = [adminUserId, ...people.map((p) => p.userId)].filter(Boolean);
      await db.delete(users).where(inArray(users.id, ids));
    }
    await pool.end();
  });

  it('is for workers only', async () => {
    const res = await post(adminAuth, '/attendance/check-in', event(gpsProjectId, CENTER));
    expect(res.status).toBe(403);
  });

  it('lists only assigned, active GPS projects with their sites', async () => {
    const res = await call(workerAuth, '/attendance/me');
    expect(res.status).toBe(200);
    const me = myAttendanceResponseSchema.parse(await res.json());
    expect(me.state).toBe('not_checked_in');
    expect(me.timezone).toBe('Asia/Kolkata');
    expect(me.projects.map((p) => p.id)).toEqual([gpsProjectId]);
    expect(me.projects[0]!.sites).toHaveLength(1);
  });

  it('refuses projects that are not GPS, or not assigned', async () => {
    const regular = await post(workerAuth, '/attendance/check-in', event(regularProjectId, CENTER));
    expect(regular.status).toBe(422);
    expect(await errorCode(regular)).toBe('PROJECT_NOT_GPS');

    const other = await post(
      workerAuth,
      '/attendance/check-in',
      event(unassignedProjectId, CENTER),
    );
    expect(other.status).toBe(403);
    expect(await errorCode(other)).toBe('NOT_ASSIGNED');
  });

  it('refuses a check-in outside the fence: no attendance, one refusal logged', async () => {
    const res = await post(workerAuth, '/attendance/check-in', event(gpsProjectId, FAR));
    expect(res.status).toBe(422);
    const body = errorResponseSchema.parse(await res.json());
    expect(body.code).toBe('OUTSIDE_GEOFENCE');
    expect(body.message).toMatch(/^You are 1\.0 km from Main gate$/);
    expect(body.details).toMatchObject({ allowedM: 58, siteName: 'Main gate' });

    const stored = await db
      .select()
      .from(attendanceEvents)
      .where(eq(attendanceEvents.companyId, companyId));
    expect(stored).toHaveLength(0);
    const refused = await db
      .select()
      .from(attendanceRefusals)
      .where(eq(attendanceRefusals.companyId, companyId));
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatchObject({ userId: workerUserId, type: 'check_in', allowedM: 58 });
  });

  it('refuses capture times outside the offline window', async () => {
    const old = await post(
      workerAuth,
      '/attendance/check-in',
      event(gpsProjectId, CENTER, 8, new Date(Date.now() - 49 * 3600 * 1000)),
    );
    expect(await errorCode(old)).toBe('CAPTURED_TOO_OLD');
    const future = await post(
      workerAuth,
      '/attendance/check-in',
      event(gpsProjectId, CENTER, 8, new Date(Date.now() + 3600 * 1000)),
    );
    expect(await errorCode(future)).toBe('CAPTURED_IN_FUTURE');
  });

  it('checks in and out inside the fence, idempotently', async () => {
    const early = await post(workerAuth, '/attendance/check-out', event(gpsProjectId, CENTER));
    expect(early.status).toBe(409);
    expect(await errorCode(early)).toBe('NOT_CHECKED_IN');

    const body = event(gpsProjectId, CENTER);
    const res = await post(workerAuth, '/attendance/check-in', body);
    expect(res.status).toBe(201);
    const checkIn = attendanceEventSchema.parse(await res.json());
    expect(checkIn).toMatchObject({
      type: 'check_in',
      projectName: 'Tower A',
      siteName: 'Main gate',
      insideFence: true,
      distanceM: 0,
      needsReview: false,
    });

    // The offline queue retries: same clientId, same answer, no second row.
    const retry = await post(workerAuth, '/attendance/check-in', body);
    expect(retry.status).toBe(200);
    expect(attendanceEventSchema.parse(await retry.json()).id).toBe(checkIn.id);

    const reused = await post(workerAuth, '/attendance/check-out', body);
    expect(await errorCode(reused)).toBe('CLIENT_ID_CONFLICT');

    const twice = await post(workerAuth, '/attendance/check-in', event(gpsProjectId, CENTER));
    expect(await errorCode(twice)).toBe('ALREADY_CHECKED_IN');

    const me = myAttendanceResponseSchema.parse(
      await (await call(workerAuth, '/attendance/me')).json(),
    );
    expect(me).toMatchObject({ state: 'checked_in', openProjectId: gpsProjectId });
    expect(me.events.map((e) => e.id)).toEqual([checkIn.id]);

    // 45 m past the edge, with 8 m accuracy: inside the 58 m slack.
    const out = await post(workerAuth, '/attendance/check-out', event(gpsProjectId, NEAR_EDGE));
    expect(out.status).toBe(201);
    const checkOut = attendanceEventSchema.parse(await out.json());
    expect(checkOut.type).toBe('check_out');
    expect(checkOut.distanceM).toBeGreaterThan(35);
    expect(checkOut.distanceM).toBeLessThan(55);
  });

  it('flags poor accuracy for review', async () => {
    const res = await post(workerAuth, '/attendance/check-in', event(gpsProjectId, CENTER, 150));
    expect(res.status).toBe(201);
    expect(attendanceEventSchema.parse(await res.json()).needsReview).toBe(true);
  });

  /** As the browser does: ask for an upload URL, then PUT the bytes. Returns the key. */
  async function uploadSelfie(contentType = 'image/jpeg') {
    const res = await post(workerAuth, '/uploads', {
      purpose: 'selfie',
      contentType,
      size: JPEG.byteLength,
    });
    expect(res.status).toBe(201);
    const target = createUploadResponseSchema.parse(await res.json());
    const url = new URL(target.uploadUrl);
    const put = await app.request(`${url.pathname}${url.search}`, {
      method: 'PUT',
      headers: target.headers,
      body: JPEG,
    });
    expect(put.status).toBe(200);
    return target.key;
  }

  it('lets only workers upload selfies, and only photos', async () => {
    const admin = await post(adminAuth, '/uploads', {
      purpose: 'selfie',
      contentType: 'image/jpeg',
      size: 10,
    });
    expect(admin.status).toBe(403);
    const pdf = await post(workerAuth, '/uploads', {
      purpose: 'selfie',
      contentType: 'application/pdf',
      size: 10,
    });
    expect(await errorCode(pdf)).toBe('UNSUPPORTED_FILE_TYPE');
    const big = await post(workerAuth, '/uploads', {
      purpose: 'selfie',
      contentType: 'image/jpeg',
      size: 3 * 1024 * 1024,
    });
    expect(await errorCode(big)).toBe('FILE_TOO_LARGE');
  });

  it("refuses selfies that are missing or someone else's", async () => {
    const missing = await post(workerAuth, '/attendance/check-out', {
      ...event(gpsProjectId, CENTER),
      selfieKey: `companies/${companyId}/selfies/${workerUserId}/2026/12/${newId()}.jpg`,
    });
    expect(await errorCode(missing)).toBe('SELFIE_NOT_UPLOADED');
    const foreign = await post(workerAuth, '/attendance/check-out', {
      ...event(gpsProjectId, CENTER),
      selfieKey: `companies/${companyId}/selfies/${adminUserId}/2026/12/${newId()}.jpg`,
    });
    expect(await errorCode(foreign)).toBe('INVALID_SELFIE');
  });

  it('stores a selfie with the event and shows it to the worker and the admin', async () => {
    const key = await uploadSelfie();
    const res = await post(workerAuth, '/attendance/check-out', {
      ...event(gpsProjectId, CENTER),
      selfieKey: key,
    });
    expect(res.status).toBe(201);
    const stored = attendanceEventSchema.parse(await res.json());
    expect(stored.hasSelfie).toBe(true);

    for (const auth of [workerAuth, adminAuth]) {
      const link = await call(auth, `/attendance/events/${stored.id}/selfie`);
      expect(link.status).toBe(200);
      const { url } = signedUrlResponseSchema.parse(await link.json());
      const u = new URL(url);
      const photo = await app.request(`${u.pathname}${u.search}`);
      expect(photo.status).toBe(200);
      expect(photo.headers.get('content-type')).toBe('image/jpeg');
    }

    const none = await post(workerAuth, '/attendance/check-in', event(gpsProjectId, CENTER));
    const plain = attendanceEventSchema.parse(await none.json());
    expect(plain.hasSelfie).toBe(false);
    const noSelfie = await call(workerAuth, `/attendance/events/${plain.id}/selfie`);
    expect(await errorCode(noSelfie)).toBe('NO_SELFIE');
  });

  it('syncs an offline batch in capture order, idempotently', async () => {
    // The worker is checked in (previous test). Captured times are just ahead, in order A, B, C.
    const at = (s: number) => new Date(Date.now() + s * 1000);
    const a = { type: 'check_out', ...event(gpsProjectId, CENTER, 8, at(60)) };
    const b = { type: 'check_in', ...event(gpsProjectId, FAR, 8, at(120)) };
    const c = { type: 'check_in', ...event(gpsProjectId, CENTER, 8, at(180)) };
    const batch = { events: [c, b, a] }; // out of order on purpose

    const first = await post(workerAuth, '/attendance/sync', batch);
    expect(first.status).toBe(200);
    const results = attendanceSyncResponseSchema.parse(await first.json()).results;
    expect(results.map((r) => [r.clientId, r.status])).toEqual([
      [a.clientId, 'created'],
      [b.clientId, 'rejected'],
      [c.clientId, 'created'],
    ]);
    expect(results[1]!.error?.code).toBe('OUTSIDE_GEOFENCE');

    // The phone lost the response and sends the same batch again.
    const again = attendanceSyncResponseSchema.parse(
      await (await post(workerAuth, '/attendance/sync', batch)).json(),
    );
    expect(again.results.map((r) => r.status)).toEqual(['duplicate', 'rejected', 'duplicate']);
    expect(again.results[0]!.event?.id).toBe(results[0]!.event?.id);
  });

  it('refuses an empty or oversized batch', async () => {
    expect((await post(workerAuth, '/attendance/sync', { events: [] })).status).toBe(400);
    const many = Array.from({ length: 51 }, () => ({
      type: 'check_in',
      ...event(gpsProjectId, CENTER),
    }));
    expect((await post(workerAuth, '/attendance/sync', { events: many })).status).toBe(400);
  });

  it('shows managers the live board, with flags and refusals', async () => {
    expect((await call(workerAuth, '/attendance/live')).status).toBe(403);

    const res = await call(adminAuth, '/attendance/live');
    expect(res.status).toBe(200);
    const board = attendanceLiveResponseSchema.parse(await res.json());
    expect(board.timezone).toBe('Asia/Kolkata');
    expect(board.workers).toHaveLength(1);
    const arun = board.workers[0]!;
    expect(arun).toMatchObject({
      name: 'Arun Worker',
      employeeCode: employeeCode.toUpperCase(),
      status: 'in', // the sync test's last event was a check-in
      projectName: 'Tower A',
      siteName: 'Main gate',
      needsReview: true, // the 150 m accuracy check-in
      outsideFence: false, // checked in after the last refusal
    });
    // The FAR check-in and the sync's outside event; the resent one is stored once.
    expect(arun.refusals).toHaveLength(2);
    expect(arun.refusals[0]!.siteName).toBe('Main gate');
    expect(arun.events.length).toBeGreaterThanOrEqual(6);
    expect(board.counts).toMatchObject({ in: 1, out: 0, notIn: 0, needsReview: 1 });

    const onProject = attendanceLiveResponseSchema.parse(
      await (await call(adminAuth, `/attendance/live?projectId=${gpsProjectId}`)).json(),
    );
    expect(onProject.workers.map((w) => w.name)).toEqual(['Arun Worker']);
    const elsewhere = attendanceLiveResponseSchema.parse(
      await (await call(adminAuth, `/attendance/live?projectId=${unassignedProjectId}`)).json(),
    );
    expect(elsewhere.workers).toEqual([]);
  });
});
