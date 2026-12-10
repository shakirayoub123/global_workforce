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

const attendanceRequestShape = {
  /** Idempotency key made on the device: a retry with the same id returns the first result. */
  clientId: z.uuid(),
  projectId: z.uuid(),
  /** Device time of the tap, with offset. May be up to 48 hours old when sent from the offline queue. */
  capturedAt: z.iso.datetime({ offset: true }),
  location: attendanceLocationSchema,
  /** Optional selfie: the `key` from `POST /uploads` with purpose `selfie`, uploaded by this worker. */
  selfieKey: z.string().min(1).max(300).optional(),
};

/** Body of check-in and check-out. The server decides inside/outside; it never trusts the device. */
export const attendanceRequestSchema = z
  .object(attendanceRequestShape)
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

/* ---------- Offline sync (plan §6.3: POST /attendance/sync) ---------- */

/** Most events accepted in one sync call. A day offline is a handful; this is a backstop. */
export const SYNC_MAX_EVENTS = 50;

export const attendanceSyncEventSchema = z
  .object({ type: attendanceEventTypeSchema, ...attendanceRequestShape })
  .meta({ id: 'AttendanceSyncEvent' });

export type AttendanceSyncEvent = z.infer<typeof attendanceSyncEventSchema>;

export const attendanceSyncRequestSchema = z
  .object({ events: z.array(attendanceSyncEventSchema).min(1).max(SYNC_MAX_EVENTS) })
  .meta({ id: 'AttendanceSyncRequest' });

export type AttendanceSyncRequest = z.infer<typeof attendanceSyncRequestSchema>;

export const attendanceSyncResultSchema = z
  .object({
    clientId: z.uuid(),
    /**
     * `created`: stored now. `duplicate`: already stored (an earlier send got through).
     * `rejected`: refused for good (e.g. outside the fence); don't resend it.
     */
    status: z.enum(['created', 'duplicate', 'rejected']),
    event: attendanceEventSchema.nullable(),
    error: z.object({ code: z.string(), message: z.string() }).nullable(),
  })
  .meta({ id: 'AttendanceSyncResult' });

export type AttendanceSyncResult = z.infer<typeof attendanceSyncResultSchema>;

export const attendanceSyncResponseSchema = z
  .object({ results: z.array(attendanceSyncResultSchema) })
  .meta({ id: 'AttendanceSyncResponse' });

export type AttendanceSyncResponse = z.infer<typeof attendanceSyncResponseSchema>;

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

/* ---------- Attendance days (plan §5 attendance_days, §6.3 GET /attendance/days) ---------- */

/**
 * The day's result. `weekly_off` / `holiday`: no work expected and none done.
 * `leave` comes with S4.4. Work on an off day or holiday is `present`, all of it overtime.
 */
export const dayStatusSchema = z
  .enum(['present', 'late', 'half_day', 'absent', 'weekly_off', 'holiday', 'leave'])
  .meta({ id: 'DayStatus' });
export type DayStatus = z.infer<typeof dayStatusSchema>;

export const DAY_STATUS_LABEL: Record<DayStatus, string> = {
  present: 'Present',
  late: 'Late',
  half_day: 'Half day',
  absent: 'Absent',
  weekly_off: 'Weekly off',
  holiday: 'Holiday',
  leave: 'Leave',
};

/** What the calendar expected that day. */
export const dayTypeSchema = z.enum(['working', 'weekly_off', 'holiday']).meta({ id: 'DayType' });
export type DayType = z.infer<typeof dayTypeSchema>;

export const attendanceDaySchema = z
  .object({
    /** Membership id of the worker. */
    workerId: z.uuid(),
    userId: z.uuid(),
    date: z.iso.date(),
    dayType: dayTypeSchema,
    status: dayStatusSchema,
    shiftName: z.string().nullable(),
    firstIn: z.iso.datetime().nullable(),
    lastOut: z.iso.datetime().nullable(),
    workedMinutes: z.number().int().min(0),
    /** Minutes after the shift start (0 when on time or no shift). */
    lateMinutes: z.number().int().min(0),
    /** Worked beyond the shift length; on an off day or holiday, everything worked. */
    overtimeMinutes: z.number().int().min(0),
    /** A check-in was never closed by a check-out; regularisation can fix it. */
    missingCheckOut: z.boolean(),
    /** An approved regularisation set this day's times. */
    regularized: z.boolean(),
    /** Approved leave on this working day (full or half), else null. */
    leaveTypeId: z.uuid().nullable(),
    leaveTypeName: z.string().nullable(),
    leaveHalfDay: z.boolean(),
    computedAt: z.iso.datetime(),
  })
  .meta({ id: 'AttendanceDay' });

export type AttendanceDay = z.infer<typeof attendanceDaySchema>;

/** Longest range one `GET /attendance/days` call covers. */
export const DAYS_MAX_RANGE = 62;

export const attendanceDaysQuerySchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    /** One worker (membership id). Workers always get only their own days. */
    workerId: z.uuid().optional(),
  })
  .refine((v) => v.from <= v.to, { message: '`from` must not be after `to`', path: ['to'] })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < DAYS_MAX_RANGE, {
    message: `At most ${DAYS_MAX_RANGE} days at a time`,
    path: ['to'],
  });

export type AttendanceDaysQuery = z.infer<typeof attendanceDaysQuerySchema>;

export const attendanceDaysResponseSchema = z
  .object({
    timezone: z.string(),
    /** Days are only final once over: the range is cut at yesterday. */
    to: z.iso.date(),
    items: z.array(attendanceDaySchema),
  })
  .meta({ id: 'AttendanceDays' });

export type AttendanceDaysResponse = z.infer<typeof attendanceDaysResponseSchema>;

/* ---------- Live board for managers (plan §6.3: GET /attendance/live) ---------- */

/** A check-in or check-out the server refused because the worker was outside every fence. */
export const attendanceRefusalSchema = z
  .object({
    id: z.uuid(),
    type: attendanceEventTypeSchema,
    projectId: z.uuid(),
    projectName: z.string(),
    /** The nearest site, which the distance is measured to. */
    siteName: z.string().nullable(),
    capturedAt: z.iso.datetime(),
    distanceM: z.number().int(),
    /** Slack the worker had: 50 m + GPS accuracy (capped). */
    allowedM: z.number().int(),
    accuracyM: z.number(),
    isMocked: z.boolean(),
  })
  .meta({ id: 'AttendanceRefusal' });

export type AttendanceRefusal = z.infer<typeof attendanceRefusalSchema>;

/** `in`: checked in now. `out`: checked in today, now checked out. `not_in`: no check-in today. */
export const liveStatusSchema = z.enum(['in', 'out', 'not_in']);
export type LiveStatus = z.infer<typeof liveStatusSchema>;

export const liveWorkerSchema = z
  .object({
    /** Membership id (as in `/workers/{id}`). */
    id: z.uuid(),
    userId: z.uuid(),
    name: z.string(),
    employeeCode: z.string().nullable(),
    status: liveStatusSchema,
    /** Where they are checked in (status `in`) or last checked out (status `out`). */
    projectName: z.string().nullable(),
    siteName: z.string().nullable(),
    /** Time of the last event today. */
    since: z.iso.datetime().nullable(),
    /** First check-in today. */
    firstCheckInAt: z.iso.datetime().nullable(),
    /** First check-in this many minutes after their shift's start (0 if before it). */
    lateMinutes: z.number().int().min(0),
    /** Checked in after start + grace on a working day. */
    late: z.boolean(),
    /** Today is a working day for them, their shift has started (plus grace), and no check-in yet. */
    overdue: z.boolean(),
    /** Approved leave today: `full` (not expected; never late or overdue) or `half`. */
    onLeave: z.enum(['full', 'half']).nullable(),
    workedMinutes: z.number().int().min(0),
    /** Today's events, oldest first. */
    events: z.array(attendanceEventSchema),
    /** Refused outside-fence attempts today, newest first. */
    refusals: z.array(attendanceRefusalSchema),
    /** The newest refusal came after their last accepted event: they may be stuck outside. */
    outsideFence: z.boolean(),
    /** At least one event today is flagged (mocked location or accuracy worse than 100 m). */
    needsReview: z.boolean(),
  })
  .meta({ id: 'LiveWorker' });

export type LiveWorker = z.infer<typeof liveWorkerSchema>;

export const attendanceLiveQuerySchema = z.object({
  /** Only workers assigned to this project or with events at it today. */
  projectId: z.uuid().optional(),
});

export const attendanceLiveResponseSchema = z
  .object({
    today: z.iso.date(),
    timezone: z.string(),
    generatedAt: z.iso.datetime(),
    counts: z.object({
      in: z.number().int(),
      out: z.number().int(),
      notIn: z.number().int(),
      late: z.number().int(),
      outsideFence: z.number().int(),
      needsReview: z.number().int(),
    }),
    workers: z.array(liveWorkerSchema),
  })
  .meta({ id: 'AttendanceLive' });

export type AttendanceLiveResponse = z.infer<typeof attendanceLiveResponseSchema>;
