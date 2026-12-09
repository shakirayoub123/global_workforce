/**
 * Worker PWA service worker (plan §4.5): lets the worker home open with no signal, so a
 * check-in can be queued offline. Kept deliberately small:
 * - /worker pages: network first, the last good copy when offline.
 * - /_next/static: cache first (file names are content hashed).
 * - Never caches /api: attendance and everything else always goes to the network; the
 *   page itself queues failed check-ins in IndexedDB.
 * Sign-out deletes the `wf-pages*` caches so a shared phone never shows the last worker.
 */
const PAGES = 'wf-pages-v1';
const STATIC = 'wf-static-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = [PAGES, STATIC];
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => !keep.includes(k)).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(cacheFirst(req));
    return;
  }
  if (req.mode === 'navigate' && url.pathname.startsWith('/worker')) {
    event.respondWith(networkFirst(req));
  }
});

async function cacheFirst(req) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(PAGES);
  try {
    const res = await fetch(req);
    // Only keep real pages, not a redirect to /login.
    if (res.ok && !res.redirected) await cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}
