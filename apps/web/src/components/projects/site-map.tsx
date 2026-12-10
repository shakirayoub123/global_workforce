'use client';

import type { Position } from '@workforce/validators';
import type { Map as MLMap, Marker } from 'maplibre-gl';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef } from 'react';
import { circleToPolygonRing, DEFAULT_CENTER, OSM_STYLE } from '@/lib/geo';

/**
 * A MapLibre canvas showing a project site as a translucent circle. In edit
 * mode, clicking the map moves the centre; the caller owns the state for
 * centre, radius and `onChange`.
 */
export function SiteMap({
  center,
  radiusM,
  editable,
  onCenterChange,
  className,
}: {
  center: Position | null;
  radiusM: number;
  editable: boolean;
  onCenterChange?: (next: Position) => void;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MLMap | null>(null);
  const markerRef = useRef<Marker | null>(null);

  // Set up the map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      // MapLibre's types quibble with the const assertion here; the shape is correct.
      style: OSM_STYLE as unknown as maplibregl.StyleSpecification,
      center: center ?? DEFAULT_CENTER,
      zoom: center ? 15 : 10,
      attributionControl: { compact: true },
    });
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    map.on('load', () => {
      map.addSource('fence', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'fence-fill',
        type: 'fill',
        source: 'fence',
        paint: { 'fill-color': '#2563eb', 'fill-opacity': 0.18 },
      });
      map.addLayer({
        id: 'fence-line',
        type: 'line',
        source: 'fence',
        paint: { 'line-color': '#2563eb', 'line-width': 2 },
      });
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // The map rebinds `editable`/`onCenterChange` via the other effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the click handler bound to the latest editable / onChange values.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !onCenterChange) return;
    if (!editable) return;
    const handler = (e: maplibregl.MapMouseEvent) => {
      onCenterChange([e.lngLat.lng, e.lngLat.lat]);
    };
    map.on('click', handler);
    map.getCanvas().style.cursor = 'crosshair';
    return () => {
      map.off('click', handler);
      map.getCanvas().style.cursor = '';
    };
  }, [editable, onCenterChange]);

  // Sync marker + circle whenever the inputs change.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const applied = () => {
      const source = map.getSource('fence') as maplibregl.GeoJSONSource | undefined;
      if (center) {
        if (!markerRef.current) {
          markerRef.current = new maplibregl.Marker({ color: '#2563eb' })
            .setLngLat(center)
            .addTo(map);
        } else {
          markerRef.current.setLngLat(center);
        }
        source?.setData({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'Polygon',
            coordinates: [circleToPolygonRing(center, radiusM)],
          },
        });
      } else {
        markerRef.current?.remove();
        markerRef.current = null;
        source?.setData({ type: 'FeatureCollection', features: [] });
      }
    };
    if (map.isStyleLoaded()) applied();
    else map.once('load', applied);
  }, [center, radiusM]);

  // When the centre jumps far (new site load), pan the camera. Zooms once; the
  // admin can manually zoom after.
  useEffect(() => {
    if (!mapRef.current || !center) return;
    mapRef.current.easeTo({ center, duration: 500 });
  }, [center]);

  return (
    <div
      ref={containerRef}
      className={className ?? 'h-72 w-full overflow-hidden rounded-xl border bg-muted'}
      role="application"
      aria-label={editable ? 'Click to place the site centre' : 'Site preview'}
    />
  );
}
