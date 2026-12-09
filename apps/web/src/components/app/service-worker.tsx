'use client';

import { useEffect } from 'react';

/**
 * Registers `public/sw.js` so the worker home opens offline (D-128). Production only:
 * in `next dev` a cached page would hide code changes.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .catch(() => {}); // the app works without it, just not offline
  }, []);
  return null;
}
