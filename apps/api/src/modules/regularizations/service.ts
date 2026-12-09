import {
  and,
  asc,
  attendanceDays,
  attendanceEvents,
  desc,
  eq,
  inArray,
  isNull,
  memberships,
  regularizationRequests,
  sql,
  users,
  withTenant,
  type Tx,
} from '@workforce/db';
import {
  REGULARIZATION_WINDOW_DAYS,
  type CreateRegularizationRequest,
  type Regularization,
  type RegularizationDecisionRequest,
  type RegularizationStatus,
} from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import type { Tenant } from '../../lib/tenant.ts';
import { companyTimezone, recomputeDays } from '../attendance/days-service.ts';
import { addDays, localDate, zonedInstant } from '../attendance/days.ts';

/** Most rows one list call returns; pending ones always come first. */
const LIST_LIMIT = 200;

const isUniqueViolation = (error: unknown) =>
  (error as { cause?: { code?: string } } | null)?.cause?.code === '23505';

/** Requests with the worker, the people involved and the day's current status. */
async function selectRegularizations(
  tx: Tx,
  where: ReturnType<typeof and>,
): Promise<Regularization[]> {
  const rows = await tx
    .select({
      id: regularizationRequests.id,
      userId: regularizationRequests.userId,
      date: regularizationRequests.date,
      checkInAt: regularizationRequests.checkInAt,
      checkOutAt: regularizationRequests.checkOutAt,
      reason: regularizationRequests.reason,
      status: regularizationRequests.status,
      requestedBy: regularizationRequests.requestedBy,
      decidedBy: regularizationRequests.decidedBy,
      decidedAt: regularizationRequests.decidedAt,
      decisionNote: regularizationRequests.decisionNote,
      createdAt: regularizationRequests.createdAt,
      workerId: memberships.id,
      employeeCode: memberships.employeeCode,
      dayStatus: attendanceDays.status,
    })
    .from(regularizationRequests)
    .innerJoin(
      memberships,
      and(
        eq(memberships.userId, regularizationRequests.userId),
        eq(memberships.role, 'worker'),
        isNull(memberships.deletedAt),
      ),
    )
    .leftJoin(
      attendanceDays,
      and(
        eq(attendanceDays.userId, regularizationRequests.userId),
        eq(attendanceDays.date, regularizationRequests.date),
      ),
    )
    .where(and(isNull(regularizationRequests.deletedAt), where))
    .orderBy(
      sql`${regularizationRequests.status} = 'pending' desc`,
      desc(regularizationRequests.createdAt),
    )
    .limit(LIST_LIMIT);

  const ids = [...new Set(rows.flatMap((r) => [r.userId, r.requestedBy, r.decidedBy ?? r.userId]))];
  const names = new Map(
    ids.length
      ? (
          await tx
            .select({ id: users.id, name: users.name })
            .from(users)
            .where(inArray(users.id, ids))
        ).map((u) => [u.id, u.name])
      : [],
  );
  return rows.map((r) => ({
    id: r.id,
    workerId: r.workerId,
    workerName: names.get(r.userId) ?? '',
    employeeCode: r.employeeCode,
    date: r.date,
    checkInAt: r.checkInAt?.toISOString() ?? null,
    checkOutAt: r.checkOutAt?.toISOString() ?? null,
    reason: r.reason,
    status: r.status,
    requestedByName: names.get(r.requestedBy) ?? '',
    byStaff: r.requestedBy !== r.userId,
    decidedByName: r.decidedBy ? (names.get(r.decidedBy) ?? '') : null,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    decisionNote: r.decisionNote,
    dayStatus: r.dayStatus,
    createdAt: r.createdAt.toISOString(),
  }));
}

async function findOne(tx: Tx, id: string): Promise<Regularization> {
  const [row] = await selectRegularizations(tx, eq(regularizationRequests.id, id));
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Request not found');
  return row;
}

/** Workers see their own requests; admins and managers everyone's, or one worker's. */
export async function listRegularizations(
  tenant: Tenant,
  userId: string,
  query: { status?: RegularizationStatus; workerId?: string },
): Promise<Regularization[]> {
  return withTenant(db, tenant.companyId, (tx) => {
    const conditions = [];
    if (tenant.role === 'worker') conditions.push(eq(regularizationRequests.userId, userId));
    else if (query.workerId) conditions.push(eq(memberships.id, query.workerId));
    if (query.status) conditions.push(eq(regularizationRequests.status, query.status));
    return selectRegularizations(tx, and(...conditions));
  });
}

/**
 * A worker asks for a fix of one past day, within the last 30 days; or staff fix a
 * worker's day directly, which is approved at once and recomputes the day.
 */
export async function createRegularization(
  tenant: Tenant,
  userId: string,
  input: CreateRegularizationRequest,
): Promise<Regularization> {
  const isStaff = tenant.role !== 'worker';
  try {
    return await withTenant(db, tenant.companyId, async (tx) => {
      const timezone = await companyTimezone(tx, tenant.companyId);
      const today = localDate(new Date(), timezone);
      if (input.date >= today) {
        throw new ApiError(422, 'DATE_NOT_PAST', 'Only days that are over can be fixed');
      }

      // Whose day: the worker themselves, or the worker staff picked.
      let target: { userId: string; createdAt: Date } | undefined;
      if (isStaff) {
        if (!input.workerId) {
          throw new ApiError(422, 'WORKER_REQUIRED', 'Pick the worker whose day to fix');
        }
        [target] = await tx
          .select({ userId: memberships.userId, createdAt: memberships.createdAt })
          .from(memberships)
          .where(
            and(
              eq(memberships.id, input.workerId),
              eq(memberships.role, 'worker'),
              isNull(memberships.deletedAt),
            ),
          );
        if (!target) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Worker not found');
      } else {
        if (input.date < addDays(today, -REGULARIZATION_WINDOW_DAYS)) {
          throw new ApiError(
            422,
            'TOO_OLD',
            `Fixes can be asked for up to ${REGULARIZATION_WINDOW_DAYS} days back. Ask your manager.`,
          );
        }
        [target] = await tx
          .select({ userId: memberships.userId, createdAt: memberships.createdAt })
          .from(memberships)
          .where(eq(memberships.id, tenant.membershipId));
      }
      if (!target) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Worker not found');
      if (input.date < localDate(target.createdAt, timezone)) {
        throw new ApiError(422, 'BEFORE_JOINING', 'That day is before the worker joined');
      }

      const checkInAt = input.checkIn ? zonedInstant(input.date, input.checkIn, timezone) : null;
      const checkOutAt = input.checkOut ? zonedInstant(input.date, input.checkOut, timezone) : null;
      await checkAgainstRecord(tx, target.userId, input.date, timezone, checkInAt, checkOutAt);

      const now = new Date();
      const [row] = await tx
        .insert(regularizationRequests)
        .values({
          companyId: tenant.companyId,
          userId: target.userId,
          date: input.date,
          checkInAt,
          checkOutAt,
          reason: input.reason,
          requestedBy: userId,
          ...(isStaff
            ? { status: 'approved' as const, decidedBy: userId, decidedAt: now }
            : { status: 'pending' as const }),
        })
        .returning({ id: regularizationRequests.id });
      if (isStaff) {
        await recomputeDays(tx, tenant.companyId, { from: input.date, to: input.date }, [
          target.userId,
        ]);
      }
      return findOne(tx, row!.id);
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ApiError(409, 'PENDING_EXISTS', 'There is already an open request for this day');
    }
    throw error;
  }
}

/**
 * A fix of only one end must fit the recorded day: a check-out alone needs a recorded
 * check-in before it; a check-in alone must come before a recorded final check-out.
 */
async function checkAgainstRecord(
  tx: Tx,
  userId: string,
  date: string,
  timezone: string,
  checkInAt: Date | null,
  checkOutAt: Date | null,
) {
  if (checkInAt && checkOutAt) return;
  const events = await tx
    .select({ type: attendanceEvents.type, capturedAt: attendanceEvents.capturedAt })
    .from(attendanceEvents)
    .where(
      and(
        eq(attendanceEvents.userId, userId),
        sql`(${attendanceEvents.capturedAt} at time zone ${timezone})::date = ${date}::date`,
      ),
    )
    .orderBy(asc(attendanceEvents.capturedAt));
  if (checkOutAt) {
    const firstIn = events.find((e) => e.type === 'check_in')?.capturedAt;
    if (!firstIn) {
      throw new ApiError(
        422,
        'CHECK_IN_NEEDED',
        'There is no check-in that day. Give the check-in time too.',
      );
    }
    if (checkOutAt <= firstIn) {
      throw new ApiError(422, 'CHECK_OUT_TOO_EARLY', 'The check-out must be after the check-in');
    }
  }
  if (checkInAt) {
    const last = events.at(-1);
    if (last?.type === 'check_out' && last.capturedAt <= checkInAt) {
      throw new ApiError(
        422,
        'CHECK_IN_TOO_LATE',
        'The check-in must be before the recorded check-out',
      );
    }
  }
}

/** Admins and managers approve or reject a pending request; approving recomputes the day. */
export async function decideRegularization(
  tenant: Tenant,
  userId: string,
  id: string,
  input: RegularizationDecisionRequest,
): Promise<Regularization> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const current = await findOne(tx, id);
    if (current.status !== 'pending') {
      throw new ApiError(409, 'NOT_PENDING', `This request is already ${current.status}`);
    }
    const [row] = await tx
      .update(regularizationRequests)
      .set({
        status: input.decision === 'approve' ? 'approved' : 'rejected',
        decidedBy: userId,
        decidedAt: new Date(),
        decisionNote: input.note || null,
      })
      .where(and(eq(regularizationRequests.id, id), eq(regularizationRequests.status, 'pending')))
      .returning({ userId: regularizationRequests.userId, date: regularizationRequests.date });
    if (!row) throw new ApiError(409, 'NOT_PENDING', 'This request was just decided');
    if (input.decision === 'approve') {
      await recomputeDays(tx, tenant.companyId, { from: row.date, to: row.date }, [row.userId]);
    }
    return findOne(tx, id);
  });
}

/** A worker withdraws their own pending request. */
export async function cancelRegularization(
  tenant: Tenant,
  userId: string,
  id: string,
): Promise<Regularization> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const [row] = await tx
      .update(regularizationRequests)
      .set({ status: 'cancelled' })
      .where(
        and(
          eq(regularizationRequests.id, id),
          eq(regularizationRequests.userId, userId),
          eq(regularizationRequests.status, 'pending'),
          isNull(regularizationRequests.deletedAt),
        ),
      )
      .returning({ id: regularizationRequests.id });
    if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'No open request of yours with this id');
    return findOne(tx, id);
  });
}
