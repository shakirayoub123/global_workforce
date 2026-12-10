import {
  and,
  asc,
  attendanceEvents,
  attendanceRefusals,
  companies,
  memberships,
  users,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  leaveRequests,
  lte,
  projectMembers,
  projectSites,
  projects,
  sql,
  withTenant,
  type Tx,
} from '@workforce/db';
import {
  GEOFENCE_TOLERANCE_M,
  LOW_ACCURACY_M,
  minutesOfDay,
  OFFLINE_WINDOW_HOURS,
  SELFIE_MAX_BYTES,
  selfieContentTypeSchema,
  type AttendanceEvent,
  type AttendanceEventType,
  type AttendanceLiveResponse,
  type AttendanceRefusal,
  type LiveWorker,
  type AttendanceProject,
  type AttendanceRequest,
  type AttendanceSyncRequest,
  type AttendanceSyncResponse,
  type AttendanceSyncResult,
  type MyAttendanceResponse,
  type SignedUrlResponse,
} from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import { isSafeKey, storage } from '../../lib/storage.ts';
import type { Tenant } from '../../lib/tenant.ts';
import { pointEwkt, selectSites, toSite } from '../projects/sites/service.ts';
import { dayTypeOf, localMinutes } from './days.ts';
import { holidayDates, recomputeDayFor, workerCalendars } from './days-service.ts';
import { uploadKeyPrefix } from '../uploads/service.ts';

/** How long a selfie view link stays valid (plan §10: signed, expiring URLs). */
const SELFIE_URL_TTL_SECONDS = 5 * 60;

/** Device clocks drift; allow a little "future" before calling a capture time wrong. */
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

const isUniqueViolation = (error: unknown) =>
  (error as { cause?: { code?: string } } | null)?.cause?.code === '23505';

const eventColumns = {
  id: attendanceEvents.id,
  clientId: attendanceEvents.clientId,
  userId: attendanceEvents.userId,
  type: attendanceEvents.type,
  projectId: attendanceEvents.projectId,
  projectName: projects.name,
  siteId: attendanceEvents.siteId,
  siteName: projectSites.name,
  capturedAt: attendanceEvents.capturedAt,
  receivedAt: attendanceEvents.receivedAt,
  insideFence: attendanceEvents.insideFence,
  distanceM: attendanceEvents.distanceM,
  accuracyM: attendanceEvents.accuracyM,
  isMocked: attendanceEvents.isMocked,
  selfieKey: attendanceEvents.selfieKey,
};

type EventRow = {
  id: string;
  clientId: string;
  userId: string;
  type: AttendanceEventType;
  projectId: string;
  projectName: string | null;
  siteId: string | null;
  siteName: string | null;
  capturedAt: Date;
  receivedAt: Date;
  insideFence: boolean;
  distanceM: number | null;
  accuracyM: number;
  isMocked: boolean;
  selfieKey: string | null;
};

export const needsReview = (accuracyM: number, isMocked: boolean) =>
  isMocked || accuracyM > LOW_ACCURACY_M;

function toEvent(row: EventRow): AttendanceEvent {
  return {
    id: row.id,
    clientId: row.clientId,
    type: row.type,
    projectId: row.projectId,
    projectName: row.projectName ?? '',
    siteId: row.siteId,
    siteName: row.siteName,
    capturedAt: row.capturedAt.toISOString(),
    receivedAt: row.receivedAt.toISOString(),
    insideFence: row.insideFence,
    distanceM: row.distanceM ?? 0,
    accuracyM: row.accuracyM,
    isMocked: row.isMocked,
    needsReview: needsReview(row.accuracyM, row.isMocked),
    hasSelfie: row.selfieKey !== null,
  };
}

function selectEvents(tx: Tx) {
  return tx
    .select(eventColumns)
    .from(attendanceEvents)
    .leftJoin(projects, eq(projects.id, attendanceEvents.projectId))
    .leftJoin(projectSites, eq(projectSites.id, attendanceEvents.siteId))
    .$dynamic();
}

/** "380 m" or "2.4 km", for messages a worker reads. */
export function formatDistance(metres: number): string {
  return metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(1)} km`;
}

/** Slack allowed around a fence: the fixed tolerance plus GPS accuracy, capped (plan §6.3). */
export const allowedDistanceM = (accuracyM: number) =>
  GEOFENCE_TOLERANCE_M + Math.min(accuracyM, LOW_ACCURACY_M);

async function companyTimezone(tx: Tx, companyId: string): Promise<string> {
  const [company] = await tx
    .select({ timezone: companies.timezone })
    .from(companies)
    .where(eq(companies.id, companyId));
  return company?.timezone ?? 'UTC';
}

/** YYYY-MM-DD of an instant in a time zone. */
const localDate = (instant: Date, timezone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(instant);

/** Events of `userId` on a local calendar day, as a WHERE clause. */
const onLocalDay = (userId: string, day: string, timezone: string) =>
  and(
    eq(attendanceEvents.userId, userId),
    sql`(${attendanceEvents.capturedAt} at time zone ${timezone})::date = ${day}::date`,
  );

/**
 * Check in or out (plan §4.5, §6.3). The server checks, in order: the capture time is
 * within the offline window; a retry of the same `clientId` returns the first result;
 * the project is an active GPS project the worker is assigned to; the worker's state
 * that day allows this event; and the location is inside a site fence, measured with
 * PostGIS. Events outside the fence are refused: not stored as attendance, but logged in
 * `attendance_refusals` for the live board.
 */
export async function recordAttendance(
  tenant: Tenant,
  userId: string,
  type: AttendanceEventType,
  request: AttendanceRequest,
): Promise<{ event: AttendanceEvent; created: boolean }> {
  const capturedAt = new Date(request.capturedAt);
  const now = Date.now();
  if (capturedAt.getTime() > now + MAX_CLOCK_SKEW_MS) {
    throw new ApiError(
      422,
      'CAPTURED_IN_FUTURE',
      "Your phone's clock is ahead. Fix the time and try again.",
    );
  }
  if (capturedAt.getTime() < now - OFFLINE_WINDOW_HOURS * 3600 * 1000) {
    throw new ApiError(
      422,
      'CAPTURED_TOO_OLD',
      `This was recorded more than ${OFFLINE_WINDOW_HOURS} hours ago. Ask your manager to fix your attendance.`,
    );
  }

  if (request.selfieKey) await checkSelfie(tenant.companyId, userId, request.selfieKey);

  const outcome = await withTenant(db, tenant.companyId, async (tx) => {
    const replay = await findReplay(tx, request.clientId, userId, type);
    if (replay) return { event: replay, created: false };

    const [project] = await tx
      .select({
        id: projects.id,
        name: projects.name,
        type: projects.type,
        status: projects.status,
      })
      .from(projects)
      .where(and(eq(projects.id, request.projectId), isNull(projects.deletedAt)));
    if (!project) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Project not found');
    if (project.type !== 'gps') {
      throw new ApiError(422, 'PROJECT_NOT_GPS', 'This project does not use GPS check-in');
    }
    if (project.status !== 'active') {
      throw new ApiError(422, 'PROJECT_NOT_ACTIVE', 'This project is not active');
    }

    const [assignment] = await tx
      .select({ id: projectMembers.id })
      .from(projectMembers)
      .where(
        and(
          eq(projectMembers.projectId, project.id),
          eq(projectMembers.membershipId, tenant.membershipId),
          isNull(projectMembers.deletedAt),
        ),
      );
    if (!assignment) {
      throw new ApiError(403, 'NOT_ASSIGNED', 'You are not assigned to this project');
    }

    // State on the day of the capture, in the company's calendar, up to the capture time,
    // so events synced late from the offline queue are judged where they happened.
    const timezone = await companyTimezone(tx, tenant.companyId);
    const [last] = await tx
      .select({
        type: attendanceEvents.type,
        projectId: attendanceEvents.projectId,
        projectName: projects.name,
      })
      .from(attendanceEvents)
      .leftJoin(projects, eq(projects.id, attendanceEvents.projectId))
      .where(
        and(
          onLocalDay(userId, localDate(capturedAt, timezone), timezone),
          lte(attendanceEvents.capturedAt, capturedAt),
        ),
      )
      .orderBy(desc(attendanceEvents.capturedAt))
      .limit(1);
    if (type === 'check_in' && last?.type === 'check_in') {
      throw new ApiError(
        409,
        'ALREADY_CHECKED_IN',
        `You are already checked in at ${last.projectName}`,
      );
    }
    if (type === 'check_out') {
      if (last?.type !== 'check_in') {
        throw new ApiError(409, 'NOT_CHECKED_IN', 'You are not checked in');
      }
      if (last.projectId !== project.id) {
        throw new ApiError(
          409,
          'WRONG_PROJECT',
          `You checked in at ${last.projectName}. Check out there.`,
        );
      }
    }

    // Nearest site by distance to its fence edge: 0 inside a polygon, or
    // distance to the centre minus the radius for a circle.
    const point = sql`ST_GeogFromText(${pointEwkt([request.location.lng, request.location.lat])})`;
    const distance = sql<number>`greatest(0, case when ${projectSites.geofence} is not null
        then ST_Distance(${projectSites.geofence}, ${point})
        else ST_Distance(${projectSites.center}, ${point}) - ${projectSites.radiusM} end)`;
    const [nearest] = await tx
      .select({
        id: projectSites.id,
        name: projectSites.name,
        distanceM: distance.as('distance_m'),
      })
      .from(projectSites)
      .where(and(eq(projectSites.projectId, project.id), isNull(projectSites.deletedAt)))
      .orderBy(sql`distance_m`)
      .limit(1);
    if (!nearest) {
      throw new ApiError(422, 'NO_SITES', 'This project has no site to check in at yet');
    }
    const distanceM = Math.round(Number(nearest.distanceM));
    const allowedM = allowedDistanceM(request.location.accuracy);
    if (distanceM > allowedM) {
      // Not thrown here: throwing would roll back the transaction, and the refusal
      // is stored (below, after it) for the managers' live board.
      return { refused: { projectId: project.id, site: nearest, distanceM, allowedM } };
    }

    let id: string;
    try {
      const [inserted] = await tx
        .insert(attendanceEvents)
        .values({
          companyId: tenant.companyId,
          userId,
          projectId: project.id,
          siteId: nearest.id,
          clientId: request.clientId,
          type,
          capturedAt,
          location: pointEwkt([request.location.lng, request.location.lat]),
          accuracyM: request.location.accuracy,
          isMocked: request.location.isMocked,
          insideFence: true,
          distanceM,
          selfieKey: request.selfieKey ?? null,
        })
        .returning({ id: attendanceEvents.id });
      id = inserted!.id;
    } catch (error) {
      // Two copies of the same offline event raced; the transaction is aborted, so the
      // client's retry gets the stored one through findReplay.
      if (isUniqueViolation(error)) {
        throw new ApiError(409, 'DUPLICATE_EVENT', 'This event is already being saved. Try again.');
      }
      throw error;
    }
    const [row] = await selectEvents(tx).where(eq(attendanceEvents.id, id));
    return { event: toEvent(row!), created: true };
  });

  if ('refused' in outcome && outcome.refused) {
    const { projectId, site, distanceM, allowedM } = outcome.refused;
    await withTenant(
      db,
      tenant.companyId,
      (tx) =>
        tx
          .insert(attendanceRefusals)
          .values({
            companyId: tenant.companyId,
            userId,
            projectId,
            siteId: site.id,
            clientId: request.clientId,
            type,
            capturedAt,
            location: pointEwkt([request.location.lng, request.location.lat]),
            accuracyM: request.location.accuracy,
            isMocked: request.location.isMocked,
            distanceM,
            allowedM,
          })
          .onConflictDoNothing(), // a resend of the same refused event is stored once
    );
    throw new ApiError(
      422,
      'OUTSIDE_GEOFENCE',
      `You are ${formatDistance(distanceM)} from ${site.name}`,
      { distanceM, allowedM, siteId: site.id, siteName: site.name },
    );
  }
  // An offline event for an earlier day changes a day that may already be computed.
  if (outcome.created && Date.now() - capturedAt.getTime() > 60_000) {
    await recomputeDayFor(tenant, userId, capturedAt);
  }
  return outcome;
}

/**
 * Offline queue upload (plan §6.3). Events run oldest first, each on its own transaction
 * through the same rules as check-in/out, so the day's state builds up in order. A
 * business-rule refusal (outside the fence, too old, ...) is `rejected` and the device
 * drops it; a repeat is `duplicate`. Anything unexpected (database down) fails the whole
 * call with 500 and the device resends the batch, which is safe because every event is
 * idempotent.
 */
export async function syncAttendance(
  tenant: Tenant,
  userId: string,
  request: AttendanceSyncRequest,
): Promise<AttendanceSyncResponse> {
  const ordered = [...request.events].sort(
    (a, b) => new Date(a.capturedAt).getTime() - new Date(b.capturedAt).getTime(),
  );
  const results: AttendanceSyncResult[] = [];
  for (const { type, ...event } of ordered) {
    try {
      let outcome;
      try {
        outcome = await recordAttendance(tenant, userId, type, event);
      } catch (error) {
        // Raced with an earlier send of the same event: this time it's a replay.
        if (error instanceof ApiError && error.code === 'DUPLICATE_EVENT') {
          outcome = await recordAttendance(tenant, userId, type, event);
        } else throw error;
      }
      results.push({
        clientId: event.clientId,
        status: outcome.created ? 'created' : 'duplicate',
        event: outcome.event,
        error: null,
      });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status >= 500) throw error;
      results.push({
        clientId: event.clientId,
        status: 'rejected',
        event: null,
        error: { code: error.code, message: error.message },
      });
    }
  }
  return { results };
}

/**
 * A selfie must be this worker's own upload (its key sits under their user id), be in
 * storage, and be a photo within the size limit. Nothing the client says about it is trusted.
 */
async function checkSelfie(companyId: string, userId: string, key: string): Promise<void> {
  if (!isSafeKey(key) || !key.startsWith(uploadKeyPrefix(companyId, 'selfie', userId))) {
    throw new ApiError(422, 'INVALID_SELFIE', 'This photo was not uploaded by you as a selfie');
  }
  const stored = await storage.stat(key);
  if (!stored) {
    throw new ApiError(422, 'SELFIE_NOT_UPLOADED', 'The photo has not finished uploading');
  }
  const type = stored.contentType?.split(';')[0]?.trim().toLowerCase();
  if (stored.size > SELFIE_MAX_BYTES || !selfieContentTypeSchema.safeParse(type).success) {
    throw new ApiError(422, 'INVALID_SELFIE', 'The selfie must be a photo of at most 2 MB');
  }
}

/**
 * A short-lived link to an event's selfie. Admins and managers see anyone's; a worker
 * only their own (others get the same 404 as a missing event).
 */
export async function getSelfieUrl(
  tenant: Tenant,
  userId: string,
  eventId: string,
): Promise<SignedUrlResponse> {
  const [row] = await withTenant(db, tenant.companyId, (tx) =>
    tx
      .select({ userId: attendanceEvents.userId, selfieKey: attendanceEvents.selfieKey })
      .from(attendanceEvents)
      .where(eq(attendanceEvents.id, eventId)),
  );
  if (!row || (tenant.role === 'worker' && row.userId !== userId)) {
    throw new ApiError(404, ErrorCode.NOT_FOUND, 'Attendance event not found');
  }
  if (!row.selfieKey) throw new ApiError(404, 'NO_SELFIE', 'No selfie was taken for this event');
  const { url, expiresAt } = storage.presignGet(row.selfieKey, SELFIE_URL_TTL_SECONDS);
  return { url, expiresAt: expiresAt.toISOString() };
}

/** The event already stored for this idempotency key, if it is the same user's same action. */
async function findReplay(
  tx: Tx,
  clientId: string,
  userId: string,
  type: AttendanceEventType,
): Promise<AttendanceEvent | null> {
  const [row] = await selectEvents(tx).where(eq(attendanceEvents.clientId, clientId));
  if (!row) return null;
  if (row.userId !== userId || row.type !== type) {
    throw new ApiError(
      409,
      'CLIENT_ID_CONFLICT',
      'This clientId was already used for another event',
    );
  }
  return toEvent(row);
}

/** Minutes between each check-in and the next check-out; an open check-in counts up to `now`. */
export function workedMinutes(
  events: Pick<AttendanceEvent, 'type' | 'capturedAt'>[],
  now: Date,
): number {
  let total = 0;
  let openedAt: number | null = null;
  for (const e of events) {
    const at = new Date(e.capturedAt).getTime();
    if (e.type === 'check_in') openedAt = at;
    else if (openedAt !== null) {
      total += at - openedAt;
      openedAt = null;
    }
  }
  if (openedAt !== null) total += now.getTime() - openedAt;
  return Math.max(0, Math.floor(total / 60_000));
}

/** Rows captured on a local calendar day, for any user. */
const capturedOnDay = (
  column: typeof attendanceEvents.capturedAt | typeof attendanceRefusals.capturedAt,
  day: string,
  timezone: string,
) => sql`(${column} at time zone ${timezone})::date = ${day}::date`;

/**
 * The managers' live board (plan §6.3): every active worker with today's status, events,
 * review flags and refused outside-fence attempts. Lateness needs shifts (S4).
 */
export async function getLiveBoard(
  tenant: Tenant,
  query: { projectId?: string },
): Promise<AttendanceLiveResponse> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const timezone = await companyTimezone(tx, tenant.companyId);
    const now = new Date();
    const today = localDate(now, timezone);

    const workerRows = await tx
      .select({
        id: memberships.id,
        userId: memberships.userId,
        name: users.name,
        employeeCode: memberships.employeeCode,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.role, 'worker'),
          eq(memberships.status, 'active'),
          isNull(memberships.deletedAt),
        ),
      )
      .orderBy(asc(users.name));

    const events = (
      await selectEvents(tx)
        .where(capturedOnDay(attendanceEvents.capturedAt, today, timezone))
        .orderBy(asc(attendanceEvents.capturedAt))
    ).map((row) => ({ userId: row.userId, event: toEvent(row) }));

    const refusalRows = await tx
      .select({
        id: attendanceRefusals.id,
        userId: attendanceRefusals.userId,
        type: attendanceRefusals.type,
        projectId: attendanceRefusals.projectId,
        projectName: projects.name,
        siteName: projectSites.name,
        capturedAt: attendanceRefusals.capturedAt,
        distanceM: attendanceRefusals.distanceM,
        allowedM: attendanceRefusals.allowedM,
        accuracyM: attendanceRefusals.accuracyM,
        isMocked: attendanceRefusals.isMocked,
      })
      .from(attendanceRefusals)
      .leftJoin(projects, eq(projects.id, attendanceRefusals.projectId))
      .leftJoin(projectSites, eq(projectSites.id, attendanceRefusals.siteId))
      .where(capturedOnDay(attendanceRefusals.capturedAt, today, timezone))
      .orderBy(desc(attendanceRefusals.capturedAt));

    // Project filter: assigned to it, or anything at it today.
    let include: Set<string> | null = null;
    if (query.projectId) {
      const assigned = await tx
        .select({ membershipId: projectMembers.membershipId })
        .from(projectMembers)
        .where(
          and(eq(projectMembers.projectId, query.projectId), isNull(projectMembers.deletedAt)),
        );
      const memberIds = new Set(assigned.map((a) => a.membershipId));
      include = new Set(workerRows.filter((w) => memberIds.has(w.id)).map((w) => w.userId));
      for (const e of events) if (e.event.projectId === query.projectId) include.add(e.userId);
      for (const r of refusalRows) if (r.projectId === query.projectId) include.add(r.userId);
    }

    // Lateness: each worker's shift, today's weekly off and holiday (S4.2).
    const calendars = new Map(
      (await workerCalendars(tx, timezone)).map((c) => [c.userId, c.shift]),
    );
    const isHoliday = (await holidayDates(tx, today, today)).has(today);
    const nowMinutes = localMinutes(now, timezone);
    // Approved leave today (S4.4): full day = not expected; half day = start time unknown.
    const onLeave = new Map(
      (
        await tx
          .select({ userId: leaveRequests.userId, halfDay: leaveRequests.halfDay })
          .from(leaveRequests)
          .where(
            and(
              eq(leaveRequests.status, 'approved'),
              isNull(leaveRequests.deletedAt),
              lte(leaveRequests.fromDate, today),
              gte(leaveRequests.toDate, today),
            ),
          )
      ).map((l) => [l.userId, l.halfDay ? ('half' as const) : ('full' as const)]),
    );

    const workers: LiveWorker[] = workerRows
      .filter((w) => !include || include.has(w.userId))
      .map((w) => {
        const mine = events.filter((e) => e.userId === w.userId).map((e) => e.event);
        const shift = calendars.get(w.userId) ?? null;
        const leave = onLeave.get(w.userId) ?? null;
        const working =
          shift !== null && !leave && dayTypeOf(today, shift, isHoliday) === 'working';
        const firstIn = mine.find((e) => e.type === 'check_in')?.capturedAt ?? null;
        const lateMinutes =
          working && firstIn
            ? Math.max(0, localMinutes(new Date(firstIn), timezone) - minutesOfDay(shift.startTime))
            : 0;
        const overdue =
          working &&
          !firstIn &&
          nowMinutes > minutesOfDay(shift.startTime) + shift.graceMinutes &&
          nowMinutes < minutesOfDay(shift.endTime);
        const refusals: AttendanceRefusal[] = refusalRows
          .filter((r) => r.userId === w.userId)
          .map((r) => ({
            id: r.id,
            type: r.type,
            projectId: r.projectId,
            projectName: r.projectName ?? '',
            siteName: r.siteName,
            capturedAt: r.capturedAt.toISOString(),
            distanceM: r.distanceM,
            allowedM: r.allowedM,
            accuracyM: r.accuracyM,
            isMocked: r.isMocked,
          }));
        const last = mine.at(-1);
        const lastRefusal = refusals[0];
        return {
          id: w.id,
          userId: w.userId,
          name: w.name,
          employeeCode: w.employeeCode,
          status: !last ? 'not_in' : last.type === 'check_in' ? 'in' : 'out',
          projectName: last?.projectName ?? null,
          siteName: last?.siteName ?? null,
          since: last?.capturedAt ?? null,
          firstCheckInAt: firstIn,
          lateMinutes,
          late: working && lateMinutes > shift.graceMinutes,
          overdue,
          onLeave: leave,
          workedMinutes: workedMinutes(mine, now),
          events: mine,
          refusals,
          outsideFence: !!lastRefusal && (!last || lastRefusal.capturedAt > last.capturedAt),
          needsReview: mine.some((e) => e.needsReview),
        };
      });

    return {
      today,
      timezone,
      generatedAt: now.toISOString(),
      counts: {
        in: workers.filter((w) => w.status === 'in').length,
        out: workers.filter((w) => w.status === 'out').length,
        notIn: workers.filter((w) => w.status === 'not_in').length,
        late: workers.filter((w) => w.late || w.overdue).length,
        outsideFence: workers.filter((w) => w.outsideFence).length,
        needsReview: workers.filter((w) => w.needsReview).length,
      },
      workers,
    };
  });
}

/** The worker's screen: today's events and state, plus where they can check in. */
export async function getMyAttendance(
  tenant: Tenant,
  userId: string,
): Promise<MyAttendanceResponse> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const timezone = await companyTimezone(tx, tenant.companyId);
    const today = localDate(new Date(), timezone);

    const rows = await selectEvents(tx)
      .where(onLocalDay(userId, today, timezone))
      .orderBy(asc(attendanceEvents.capturedAt));
    const events = rows.map(toEvent);
    const last = events.at(-1);

    const assigned = await tx
      .select({ id: projects.id, name: projects.name, color: projects.color })
      .from(projectMembers)
      .innerJoin(projects, eq(projects.id, projectMembers.projectId))
      .where(
        and(
          eq(projectMembers.membershipId, tenant.membershipId),
          isNull(projectMembers.deletedAt),
          eq(projects.type, 'gps'),
          eq(projects.status, 'active'),
          isNull(projects.deletedAt),
        ),
      )
      .orderBy(asc(projects.name));
    const siteRows = assigned.length
      ? await selectSites(tx)
          .where(
            and(
              inArray(
                projectSites.projectId,
                assigned.map((p) => p.id),
              ),
              isNull(projectSites.deletedAt),
            ),
          )
          .orderBy(asc(projectSites.name))
      : [];
    const sites = siteRows.map(toSite);
    const projectList: AttendanceProject[] = assigned.map((p) => ({
      ...p,
      sites: sites.filter((s) => s.projectId === p.id),
    }));

    return {
      today,
      timezone,
      state: !last ? 'not_checked_in' : last.type === 'check_in' ? 'checked_in' : 'checked_out',
      openProjectId: last?.type === 'check_in' ? last.projectId : null,
      events,
      workedMinutes: workedMinutes(events, new Date()),
      projects: projectList,
    };
  });
}
