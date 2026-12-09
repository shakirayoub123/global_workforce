import type { AttendanceEventType, AttendanceRequest } from '@workforce/validators';
import { api } from '@/lib/api';

/**
 * Offline queue for check-ins and check-outs (plan §4.5, §6.3), kept in IndexedDB so it
 * survives closing the browser. Each item is tagged with the user and company it was made
 * by and is only ever sent by that same sign-in: on a shared phone one worker's queued
 * event must never be sent under another worker's session.
 */
export type QueuedEvent = {
  clientId: string;
  userId: string;
  companyId: string;
  type: AttendanceEventType;
  /** `selfieKey` is filled in once the photo has been uploaded. */
  body: AttendanceRequest;
  /** The shrunk selfie, until it is uploaded. */
  photo: Blob | null;
  queuedAt: number;
};

const DB_NAME = 'workforce';
const STORE = 'attendance-queue';
const SYNC_BATCH = 50; // SYNC_MAX_EVENTS on the API

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'clientId' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = op(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const saveQueued = (item: QueuedEvent) => run('readwrite', (s) => s.put(item));
export const removeQueued = (clientId: string) => run('readwrite', (s) => s.delete(clientId));

/** This user's queued events in this company, oldest capture first. */
export async function listQueued(userId: string, companyId: string): Promise<QueuedEvent[]> {
  if (typeof indexedDB === 'undefined') return [];
  const all = (await run('readonly', (s) => s.getAll())) as QueuedEvent[];
  return all
    .filter((e) => e.userId === userId && e.companyId === companyId)
    .sort((a, b) => a.body.capturedAt.localeCompare(b.body.capturedAt));
}

/** True when a fetch failed without any answer from the server (offline, DNS, dropped). */
export const isNetworkError = (err: unknown) => err instanceof TypeError;

/** Uploads a (shrunk) selfie and returns its key. Throws TypeError when offline. */
export async function uploadSelfie(companyId: string, photo: Blob): Promise<string> {
  const { data, error } = await api.POST('/api/v1/uploads', {
    params: { header: { 'x-company-id': companyId } },
    body: { purpose: 'selfie', contentType: 'image/jpeg', size: photo.size },
  });
  if (!data) throw new Error(error?.message ?? 'Could not upload the photo');
  const put = await fetch(data.uploadUrl, {
    method: data.method,
    headers: data.headers,
    body: photo,
  });
  if (!put.ok) throw new Error('Could not upload the photo. Try again.');
  return data.key;
}

export type FlushResult = {
  /** Events the server now has (stored now or earlier). */
  sent: number;
  /** Events the server refused for good, with its reason; already removed from the queue. */
  rejected: { item: QueuedEvent; message: string }[];
  /** Stopped early because there's no network (or the server is busy); items stay queued. */
  stalled: boolean;
};

let inFlight: Promise<FlushResult> | null = null;

/** Sends this user's queue. Concurrent calls share one run, so nothing is sent twice at once. */
export function flushQueue(userId: string, companyId: string): Promise<FlushResult> {
  inFlight ??= doFlush(userId, companyId).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function doFlush(userId: string, companyId: string): Promise<FlushResult> {
  const result: FlushResult = { sent: 0, rejected: [], stalled: false };
  const items = (await listQueued(userId, companyId)).slice(0, SYNC_BATCH);
  if (items.length === 0) return result;

  // Photos first, so each event goes out with its selfie key.
  for (const item of items) {
    if (!item.photo || item.body.selfieKey) continue;
    try {
      item.body = { ...item.body, selfieKey: await uploadSelfie(companyId, item.photo) };
    } catch (err) {
      if (isNetworkError(err)) return { ...result, stalled: true };
      // The photo itself was refused: keep the attendance, drop the photo.
    }
    item.photo = null;
    await saveQueued(item);
  }

  let response;
  try {
    response = await api.POST('/api/v1/attendance/sync', {
      params: { header: { 'x-company-id': companyId } },
      body: { events: items.map((i) => ({ type: i.type, ...i.body })) },
    });
  } catch (err) {
    if (isNetworkError(err)) return { ...result, stalled: true };
    throw err;
  }
  if (!response.data) return { ...result, stalled: true }; // 429 or 5xx: try again later

  const byId = new Map(items.map((i) => [i.clientId, i]));
  for (const r of response.data.results) {
    const item = byId.get(r.clientId);
    if (!item) continue;
    await removeQueued(r.clientId);
    if (r.status === 'rejected') {
      result.rejected.push({ item, message: r.error?.message ?? 'Refused' });
    } else {
      result.sent += 1;
    }
  }
  return result;
}
