import { z } from 'zod';
import { projectSiteSchema } from './project_sites.ts';

/** GPS attendance (plan §4.5, §6.3). */

export const attendanceEventTypeSchema = z.enum(['check_in', 'check_out']);
export type AttendanceEventType = z.infer<typeof attendanceEventTypeSchema>;

/** Slack added to every fence, in metres, before GPS accuracy (plan §6.3). */
export const GEOFENCE_TOLERANCE_M = 50;
/** Accuracy worse than this is flagged for review, and counts only up to this much as slack. */
export const LOW_ACCURACY_M = 100;
/** Events captured offline are accepted this long after `capturedAt` (plan §6.3). */
export const OFFLINE_WINDOW_HOURS = 48;

export const attendanceLocationSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    /** Device-reported accuracy radius in metres. */
    accuracy: z.number().min(0).max(100_000),
    /** True when the phone reports a mock (fake GPS) provider. Browsers can't tell. */
    isMocked: z.boolean().default(false),
  })
  .meta({ id: 'AttendanceLocation' });

/** Body of check-in and check-out. The server decides inside/outside; it never trusts the device. */
export const attendanceRequestSchema = z
  .object({
    /** Idempotency key made on the device: a retry with the same id returns the first result. */
    clientId: z.uuid(),
    projectId: z.uuid(),
    /** Device time of the tap, with offset. May be up to 48 hours old when sent from the offline queue. */
    capturedAt: z.iso.datetime({ offset: true }),
    location: attendanceLocationSchema,
    /** Optional selfie: the `key` from `POST /uploads` with purpose `selfie`, uploaded by this worker. */
    selfieKey: z.string().min(1).max(300).optional(),
  })
  .meta({ id: 'AttendanceRequest' });

export type AttendanceRequest = z.infer<typeof attendanceRequestSchema>;

export const attendanceEventSchema = z
  .object({
    id: z.uuid(),
    clientId: z.uuid(),
    type: attendanceEventTypeSchema,
    projectId: z.uuid(),
    projectName: z.string(),
    siteId: z.uuid().nullable(),
    siteName: z.string().nullable(),
    capturedAt: z.iso.datetime(),
    receivedAt: z.iso.datetime(),
    insideFence: z.boolean(),
    /** Metres from the nearest site's fence edge (0 = inside the drawn fence). */
    distanceM: z.number().int(),
    accuracyM: z.number(),
    isMocked: z.boolean(),
    /** Mocked location or accuracy worse than 100 m: a manager should look at it. */
    needsReview: z.boolean(),
    /** True when a selfie was taken; view it with `GET /attendance/events/{id}/selfie`. */
    hasSelfie: z.boolean(),
  })
  .meta({ id: 'AttendanceEvent' });

export const attendanceEventIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Attendance event id' }),
});

export type AttendanceEvent = z.infer<typeof attendanceEventSchema>;

export const attendanceStateSchema = z.enum(['not_checked_in', 'checked_in', 'checked_out']);
export type AttendanceState = z.infer<typeof attendanceStateSchema>;

/** A GPS project the worker is assigned to, with the sites they can check in at. */
export const attendanceProjectSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    color: z.string().nullable(),
    sites: z.array(projectSiteSchema),
  })
  .meta({ id: 'AttendanceProject' });

export type AttendanceProject = z.infer<typeof attendanceProjectSchema>;

/** The worker's attendance screen in one call. */
export const myAttendanceResponseSchema = z
  .object({
    /** Today's date in the company's time zone. */
    today: z.iso.date(),
    timezone: z.string(),
    state: attendanceStateSchema,
    /** The project the worker is checked in to, when `state` is `checked_in`. */
    openProjectId: z.uuid().nullable(),
    /** Today's events, oldest first. */
    events: z.array(attendanceEventSchema),
    /** Minutes from each check-in to its check-out today; an open check-in counts up to now. */
    workedMinutes: z.number().int().min(0),
    projects: z.array(attendanceProjectSchema),
  })
  .meta({ id: 'MyAttendance' });

export type MyAttendanceResponse = z.infer<typeof myAttendanceResponseSchema>;
