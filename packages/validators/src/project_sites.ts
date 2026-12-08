import { z } from 'zod';

/**
 * A site can be a circle (centre + radius) or a drawn polygon (plan §6.2).
 * S2.3b ships the circle flow; polygons are reserved for a follow-up, but the
 * schemas already accept both so the API shape doesn't change later.
 */
export const siteShapeSchema = z.enum(['circle', 'polygon']).meta({ id: 'SiteShape' });
export type SiteShape = z.infer<typeof siteShapeSchema>;

const longitudeSchema = z.number().min(-180).max(180);
const latitudeSchema = z.number().min(-90).max(90);

/** `[lng, lat]`, the GeoJSON order. */
export const positionSchema = z.tuple([longitudeSchema, latitudeSchema]);
export type Position = z.infer<typeof positionSchema>;

/** 5 m to 5 km, enough for a construction site without inviting accidents. */
const radiusMetresSchema = z.number().int().min(5).max(5_000);

/** One site on a project. One of `circle` or `polygon` is always set. */
export const projectSiteSchema = z
  .object({
    id: z.uuid(),
    projectId: z.uuid(),
    name: z.string(),
    address: z.string().nullable(),
    shape: siteShapeSchema,
    /** Present when `shape === 'circle'`. */
    circle: z.object({ center: positionSchema, radiusM: radiusMetresSchema }).nullable(),
    /** Present when `shape === 'polygon'`. GeoJSON ring (closed), `[lng, lat]` points. */
    polygon: z.array(positionSchema).min(4).nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ProjectSite' });

export type ProjectSite = z.infer<typeof projectSiteSchema>;

export const projectSiteListResponseSchema = z
  .object({ items: z.array(projectSiteSchema) })
  .meta({ id: 'ProjectSiteList' });

export const projectSiteIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Project id' }),
  siteId: z.uuid().meta({ param: { name: 'siteId', in: 'path' }, description: 'Site id' }),
});

const circleBody = z.object({
  center: positionSchema,
  radiusM: radiusMetresSchema,
});

/** Create one site. Either `circle` or `polygon` is required (exactly one). */
export const createProjectSiteRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    address: z.string().trim().max(500).optional(),
    circle: circleBody.optional(),
    polygon: z.array(positionSchema).min(4).optional(),
  })
  .refine(
    (v) => (v.circle ? 1 : 0) + (v.polygon ? 1 : 0) === 1,
    'Give exactly one of circle or polygon',
  )
  .refine((v) => !v.polygon || isClosedRing(v.polygon), {
    message: 'Polygon must be a closed ring (first point equals last)',
    path: ['polygon'],
  })
  .meta({ id: 'CreateProjectSiteRequest' });

export type CreateProjectSiteRequest = z.infer<typeof createProjectSiteRequestSchema>;

export const updateProjectSiteRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    address: z.string().trim().max(500).nullable().optional(),
    circle: circleBody.optional(),
    polygon: z.array(positionSchema).min(4).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change')
  .refine(
    (v) => (v.circle ? 1 : 0) + (v.polygon ? 1 : 0) <= 1,
    'Give only one of circle or polygon',
  )
  .refine((v) => !v.polygon || isClosedRing(v.polygon), {
    message: 'Polygon must be a closed ring (first point equals last)',
    path: ['polygon'],
  })
  .meta({ id: 'UpdateProjectSiteRequest' });

export type UpdateProjectSiteRequest = z.infer<typeof updateProjectSiteRequestSchema>;

function isClosedRing(ring: Position[]): boolean {
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  return first[0] === last[0] && first[1] === last[1];
}
