import {
  and,
  asc,
  eq,
  isNull,
  projectSites,
  projects,
  sql,
  withTenant,
  type Tx,
} from '@workforce/db';
import type {
  CreateProjectSiteRequest,
  Position,
  ProjectSite,
  UpdateProjectSiteRequest,
} from '@workforce/validators';
import { db } from '../../../lib/db.ts';
import { ApiError, ErrorCode } from '../../../lib/errors.ts';
import type { Tenant } from '../../../lib/tenant.ts';

/**
 * We read geometry as GeoJSON text (`ST_AsGeoJSON`) and let the API shape the
 * row into the typed envelope — `circle | polygon`. Writing goes back in as
 * EWKT so PostGIS validates the SRID in one round-trip.
 */
const siteRow = {
  id: projectSites.id,
  projectId: projectSites.projectId,
  name: projectSites.name,
  address: projectSites.address,
  radiusM: projectSites.radiusM,
  centerJson: sql<string | null>`ST_AsGeoJSON(${projectSites.center})`.as('center_json'),
  geofenceJson: sql<string | null>`ST_AsGeoJSON(${projectSites.geofence})`.as('geofence_json'),
  createdAt: projectSites.createdAt,
} as const;

type Row = {
  id: string;
  projectId: string;
  name: string;
  address: string | null;
  radiusM: number | null;
  centerJson: string | null;
  geofenceJson: string | null;
  createdAt: Date;
};

function parsePoint(json: string | null): Position | null {
  if (!json) return null;
  const g = JSON.parse(json) as { type: string; coordinates: [number, number] };
  if (g.type !== 'Point') return null;
  return [g.coordinates[0], g.coordinates[1]];
}

function parsePolygonRing(json: string | null): Position[] | null {
  if (!json) return null;
  const g = JSON.parse(json) as { type: string; coordinates: [number, number][][] };
  if (g.type !== 'Polygon') return null;
  // We only store one outer ring (no holes); return it as `[lng, lat][]`.
  return g.coordinates[0] ?? null;
}

/** Shapes a row from selectSites into the API's circle-or-polygon site. */
export function toSite(row: Row): ProjectSite {
  const center = parsePoint(row.centerJson);
  const polygon = parsePolygonRing(row.geofenceJson);
  if (polygon) {
    return {
      id: row.id,
      projectId: row.projectId,
      name: row.name,
      address: row.address,
      shape: 'polygon',
      circle: null,
      polygon,
      createdAt: row.createdAt.toISOString(),
    };
  }
  if (center && row.radiusM !== null) {
    return {
      id: row.id,
      projectId: row.projectId,
      name: row.name,
      address: row.address,
      shape: 'circle',
      circle: { center, radiusM: row.radiusM },
      polygon: null,
      createdAt: row.createdAt.toISOString(),
    };
  }
  // Can't happen if the check constraint is intact; be loud if it does.
  throw new Error(`Site ${row.id} has no fence`);
}

export function pointEwkt(p: Position): string {
  // SRID=4326 is the lng/lat system every browser and phone uses.
  return `SRID=4326;POINT(${p[0]} ${p[1]})`;
}

function polygonEwkt(ring: Position[]): string {
  const coords = ring.map(([lng, lat]) => `${lng} ${lat}`).join(', ');
  return `SRID=4326;POLYGON((${coords}))`;
}

/** Sites with geometry as GeoJSON text; filter with .where(). */
export function selectSites(tx: Tx) {
  return tx.select(siteRow).from(projectSites).$dynamic();
}

async function assertProjectExists(tx: Tx, projectId: string) {
  const [row] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)));
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Project not found');
}

async function findSite(tx: Tx, projectId: string, siteId: string): Promise<Row> {
  const [row] = await selectSites(tx).where(
    and(
      eq(projectSites.projectId, projectId),
      eq(projectSites.id, siteId),
      isNull(projectSites.deletedAt),
    ),
  );
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Site not found');
  return row;
}

export async function listProjectSites(tenant: Tenant, projectId: string): Promise<ProjectSite[]> {
  const rows = await withTenant(db, tenant.companyId, async (tx) => {
    await assertProjectExists(tx, projectId);
    return selectSites(tx)
      .where(and(eq(projectSites.projectId, projectId), isNull(projectSites.deletedAt)))
      .orderBy(asc(projectSites.name));
  });
  return rows.map(toSite);
}

export async function createProjectSite(
  tenant: Tenant,
  projectId: string,
  input: CreateProjectSiteRequest,
): Promise<ProjectSite> {
  return withTenant(db, tenant.companyId, async (tx) => {
    await assertProjectExists(tx, projectId);
    const [row] = await tx
      .insert(projectSites)
      .values({
        companyId: tenant.companyId,
        projectId,
        name: input.name,
        address: input.address ?? null,
        center: input.circle ? pointEwkt(input.circle.center) : null,
        radiusM: input.circle?.radiusM ?? null,
        geofence: input.polygon ? polygonEwkt(input.polygon) : null,
      })
      .returning({ id: projectSites.id });
    return toSite(await findSite(tx, projectId, row!.id));
  });
}

export async function updateProjectSite(
  tenant: Tenant,
  projectId: string,
  siteId: string,
  change: UpdateProjectSiteRequest,
): Promise<ProjectSite> {
  return withTenant(db, tenant.companyId, async (tx) => {
    await assertProjectExists(tx, projectId);
    await findSite(tx, projectId, siteId);
    const patch: Record<string, unknown> = {};
    if ('name' in change) patch.name = change.name;
    if ('address' in change) patch.address = change.address ?? null;
    // Only one of circle/polygon ever comes in (refined in the validator).
    if (change.circle) {
      patch.center = pointEwkt(change.circle.center);
      patch.radiusM = change.circle.radiusM;
      patch.geofence = null;
    } else if (change.polygon) {
      patch.geofence = polygonEwkt(change.polygon);
      patch.center = null;
      patch.radiusM = null;
    }
    await tx.update(projectSites).set(patch).where(eq(projectSites.id, siteId));
    return toSite(await findSite(tx, projectId, siteId));
  });
}

export async function deleteProjectSite(
  tenant: Tenant,
  projectId: string,
  siteId: string,
): Promise<void> {
  await withTenant(db, tenant.companyId, async (tx) => {
    await assertProjectExists(tx, projectId);
    const result = await tx
      .update(projectSites)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(projectSites.projectId, projectId),
          eq(projectSites.id, siteId),
          isNull(projectSites.deletedAt),
        ),
      )
      .returning({ id: projectSites.id });
    if (result.length === 0) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Site not found');
  });
}
