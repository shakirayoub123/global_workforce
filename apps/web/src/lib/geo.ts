import type { Position } from '@workforce/validators';

/** Default map centre — Mumbai, India. Overridden by browser geolocation when available. */
export const DEFAULT_CENTER: Position = [72.8777, 19.076];

/**
 * A GeoJSON Polygon approximating a geographic circle around `center`, with
 * `steps` points. 64 is dense enough to look round at any zoom a worker uses.
 */
export function circleToPolygonRing(center: Position, radiusM: number, steps = 64): Position[] {
  const ring: Position[] = [];
  for (let i = 0; i < steps; i++) {
    const bearing = (i * 360) / steps;
    ring.push(destinationPoint(center, radiusM, bearing));
  }
  ring.push(ring[0]!); // close the ring
  return ring;
}

/** Point reached after travelling `distanceM` on bearing from `center` (Haversine). */
export function destinationPoint(center: Position, distanceM: number, bearing: number): Position {
  const R = 6_371_000; // Earth radius in metres.
  const d = distanceM / R;
  const brng = (bearing * Math.PI) / 180;
  const lat1 = (center[1] * Math.PI) / 180;
  const lng1 = (center[0] * Math.PI) / 180;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brng),
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2),
    );
  return [(lng2 * 180) / Math.PI, (lat2 * 180) / Math.PI];
}

/** Shows e.g. "120 m" or "1.2 km" — same formatting the worker PWA will show at check-in. */
export function formatMetres(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 10_000 ? 2 : 1)} km`;
}

/**
 * Permissive OSM-tiles style — fine for local dev. Production swaps the tile
 * source (plan §9: Protomaps / MapTiler, never openstreetmap.org for prod).
 */
export const OSM_STYLE = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://a.tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
      maxzoom: 19,
    },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
} as const;
