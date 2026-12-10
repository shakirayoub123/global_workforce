import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  leaveBalances,
  leaveRequests,
  leaveTypes,
  lte,
  memberships,
  sql,
  users,
  withTenant,
  type Tx,
} from '@workforce/db';
import {
  LEAVE_BACKDATE_DAYS,
  type CreateLeaveRequest,
  type Leave,
  type LeaveBalance,
  type LeaveBalanceListResponse,
  type LeaveDecisionRequest,
  type LeaveStatus,
  type SetLeaveBalanceRequest,
} from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import type { Tenant } from '../../lib/tenant.ts';
import {
  companyTimezone,
  holidayDates,
  recomputeDays,
  workerCalendars,
} from '../attendance/days-service.ts';
import { addDays, dayTypeOf, datesBetween, localDate } from '../attendance/days.ts';
import { findLeaveType, toDays, toUnits } from '../leave-types/service.ts';

/** Most rows one list call returns; pending ones always come first. */
const LIST_LIMIT = 200;

type Worker = { membershipId: string; userId: string; createdAt: Date };

/** A live worker of the company by membership id, or a 404. */
async function findWorker(tx: Tx, membershipId: string): Promise<Worker> {
  const [row] = await tx
    .select({
      membershipId: memberships.id,
      userId: memberships.userId,
      createdAt: memberships.createdAt,
    })
    .from(memberships)
    .where(
      and(
        eq(memberships.id, membershipId),
        eq(memberships.role, 'worker'),
        isNull(memberships.deletedAt),
      ),
    );
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Worker not found');
  return row;
}

/* ---------- Listing ---------- */

async function selectLeaves(tx: Tx, where: ReturnType<typeof and>): Promise<Leave[]> {
  const rows = await tx
    .select({
      id: leaveRequests.id,
      userId: leaveRequests.userId,
      leaveTypeId: leaveRequests.leaveTypeId,
      leaveTypeName: leaveTypes.name,
      leaveTypeCode: leaveTypes.code,
      from: leaveRequests.fromDate,
      to: leaveRequests.toDate,
      halfDay: leaveRequests.halfDay,
      units: leaveRequests.units,
      reason: leaveRequests.reason,
      status: leaveRequests.status,
      requestedBy: leaveRequests.requestedBy,
      decidedBy: leaveRequests.decidedBy,
      decidedAt: leaveRequests.decidedAt,
      decisionNote: leaveRequests.decisionNote,
      createdAt: leaveRequests.createdAt,
      workerId: memberships.id,
      employeeCode: memberships.employeeCode,
    })
    .from(leaveRequests)
    .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
    .innerJoin(
      memberships,
      and(
        eq(memberships.userId, leaveRequests.userId),
        eq(memberships.role, 'worker'),
        isNull(memberships.deletedAt),
      ),
    )
    .where(and(isNull(leaveRequests.deletedAt), where))
    .orderBy(sql`${leaveRequests.status} = 'pending' desc`, desc(leaveRequests.fromDate))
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
    leaveTypeId: r.leaveTypeId,
    leaveTypeName: r.leaveTypeName,
    leaveTypeCode: r.leaveTypeCode,
    from: r.from,
    to: r.to,
    halfDay: r.halfDay,
    days: toDays(r.units),
    reason: r.reason,
    status: r.status,
    requestedByName: names.get(r.requestedBy) ?? '',
    byStaff: r.requestedBy !== r.userId,
    decidedByName: r.decidedBy ? (names.get(r.decidedBy) ?? '') : null,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    decisionNote: r.decisionNote,
    createdAt: r.createdAt.toISOString(),
  }));
}

async function findOne(tx: Tx, id: string): Promise<Leave> {
  const [row] = await selectLeaves(tx, eq(leaveRequests.id, id));
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Leave not found');
  return row;
}

/** Workers see their own leave; admins and managers everyone's, or one worker's. */
export async function listLeaves(
  tenant: Tenant,
  userId: string,
  query: { status?: LeaveStatus; workerId?: string; year?: number },
): Promise<Leave[]> {
  return withTenant(db, tenant.companyId, (tx) => {
    const conditions = [];
    if (tenant.role === 'worker') conditions.push(eq(leaveRequests.userId, userId));
    else if (query.workerId) conditions.push(eq(memberships.id, query.workerId));
    if (query.status) conditions.push(eq(leaveRequests.status, query.status));
    if (query.year) {
      conditions.push(
        gte(leaveRequests.fromDate, `${query.year}-01-01`),
        lte(leaveRequests.fromDate, `${query.year}-12-31`),
      );
    }
    return selectLeaves(tx, and(...conditions));
  });
}

/* ---------- Counting ---------- */

/**
 * Half-day units a request charges: 2 per working day of the worker in the range
 * (their shift's weekly offs and company holidays are skipped), or 1 for a half day.
 */
async function unitsFor(
  tx: Tx,
  timezone: string,
  userId: string,
  input: { from: string; to: string; halfDay: boolean },
): Promise<number> {
  const [calendar] = await workerCalendars(tx, timezone, [userId]);
  const offDays = await holidayDates(tx, input.from, input.to);
  const working = datesBetween(input.from, input.to).filter(
    (d) => dayTypeOf(d, calendar?.shift ?? null, offDays.has(d)) === 'working',
  ).length;
  return input.halfDay ? Math.min(working, 1) : working * 2;
}

type UnitBalance = { quota: number | null; adjusted: boolean; used: number; pending: number };

/** One worker's quota, approved and pending units for a type and year. */
async function unitBalance(
  tx: Tx,
  userId: string,
  type: { id: string; yearlyQuotaUnits: number | null },
  year: number,
): Promise<UnitBalance> {
  const [own] = await tx
    .select({ quotaUnits: leaveBalances.quotaUnits })
    .from(leaveBalances)
    .where(
      and(
        eq(leaveBalances.userId, userId),
        eq(leaveBalances.leaveTypeId, type.id),
        eq(leaveBalances.year, year),
        isNull(leaveBalances.deletedAt),
      ),
    );
  const sums = await tx
    .select({
      status: leaveRequests.status,
      units: sql<number>`coalesce(sum(${leaveRequests.units}), 0)::int`,
    })
    .from(leaveRequests)
    .where(
      and(
        eq(leaveRequests.userId, userId),
        eq(leaveRequests.leaveTypeId, type.id),
        inArray(leaveRequests.status, ['approved', 'pending']),
        isNull(leaveRequests.deletedAt),
        gte(leaveRequests.fromDate, `${year}-01-01`),
        lte(leaveRequests.fromDate, `${year}-12-31`),
      ),
    )
    .groupBy(leaveRequests.status);
  return {
    quota: own ? own.quotaUnits : type.yearlyQuotaUnits,
    adjusted: !!own,
    used: sums.find((s) => s.status === 'approved')?.units ?? 0,
    pending: sums.find((s) => s.status === 'pending')?.units ?? 0,
  };
}

/* ---------- Requests ---------- */

/**
 * A worker asks for leave (from up to 30 days back); or staff record leave for a worker,
 * approved at once. Charged days must fit the year's balance and may not overlap other
 * open or approved leave.
 */
export async function createLeave(
  tenant: Tenant,
  userId: string,
  input: CreateLeaveRequest,
): Promise<Leave> {
  const isStaff = tenant.role !== 'worker';
  return withTenant(db, tenant.companyId, async (tx) => {
    const timezone = await companyTimezone(tx, tenant.companyId);
    const today = localDate(new Date(), timezone);

    let target: Worker;
    if (isStaff) {
      if (!input.workerId) {
        throw new ApiError(422, 'WORKER_REQUIRED', 'Pick the worker who is on leave');
      }
      target = await findWorker(tx, input.workerId);
    } else {
      if (input.from < addDays(today, -LEAVE_BACKDATE_DAYS)) {
        throw new ApiError(
          422,
          'TOO_OLD',
          `Leave can be asked for up to ${LEAVE_BACKDATE_DAYS} days back. Ask your manager.`,
        );
      }
      target = await findWorker(tx, tenant.membershipId);
    }
    if (input.from < localDate(target.createdAt, timezone)) {
      throw new ApiError(422, 'BEFORE_JOINING', 'That day is before the worker joined');
    }
    const type = await findLeaveType(tx, input.leaveTypeId);

    // One request at a time per worker, so two at once can't both pass the checks below.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${'leave:' + target.userId}::text))`,
    );

    const units = await unitsFor(tx, timezone, target.userId, input);
    if (units === 0) {
      throw new ApiError(
        422,
        'NO_WORKING_DAYS',
        'Those dates are all weekly offs or holidays; no leave is needed',
      );
    }

    const [overlap] = await tx
      .select({ from: leaveRequests.fromDate, to: leaveRequests.toDate })
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.userId, target.userId),
          inArray(leaveRequests.status, ['approved', 'pending']),
          isNull(leaveRequests.deletedAt),
          lte(leaveRequests.fromDate, input.to),
          gte(leaveRequests.toDate, input.from),
        ),
      )
      .limit(1);
    if (overlap) {
      throw new ApiError(
        409,
        'OVERLAPS',
        `There is already leave from ${overlap.from} to ${overlap.to}`,
        { from: overlap.from, to: overlap.to },
      );
    }

    const balance = await unitBalance(tx, target.userId, type, Number(input.from.slice(0, 4)));
    if (balance.quota !== null) {
      const available = balance.quota - balance.used - balance.pending;
      if (units > available) {
        throw new ApiError(
          422,
          'NOT_ENOUGH_BALANCE',
          `Only ${toDays(Math.max(0, available))} days of ${type.name} left; this needs ${toDays(units)}`,
          { available: toDays(available), needed: toDays(units) },
        );
      }
    }

    const [row] = await tx
      .insert(leaveRequests)
      .values({
        companyId: tenant.companyId,
        userId: target.userId,
        leaveTypeId: type.id,
        fromDate: input.from,
        toDate: input.to,
        halfDay: input.halfDay,
        units,
        reason: input.reason,
        requestedBy: userId,
        ...(isStaff
          ? { status: 'approved' as const, decidedBy: userId, decidedAt: new Date() }
          : { status: 'pending' as const }),
      })
      .returning({ id: leaveRequests.id });
    if (isStaff) {
      // Past days change now; future ones are judged when they pass.
      await recomputeDays(tx, tenant.companyId, { from: input.from, to: input.to }, [
        target.userId,
      ]);
    }
    return findOne(tx, row!.id);
  });
}

/** Admins and managers approve or reject a pending request; approving recomputes past days. */
export async function decideLeave(
  tenant: Tenant,
  userId: string,
  id: string,
  input: LeaveDecisionRequest,
): Promise<Leave> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const current = await findOne(tx, id);
    if (current.status !== 'pending') {
      throw new ApiError(409, 'NOT_PENDING', `This request is already ${current.status}`);
    }
    const [row] = await tx
      .update(leaveRequests)
      .set({
        status: input.decision === 'approve' ? 'approved' : 'rejected',
        decidedBy: userId,
        decidedAt: new Date(),
        decisionNote: input.note || null,
      })
      .where(and(eq(leaveRequests.id, id), eq(leaveRequests.status, 'pending')))
      .returning({
        userId: leaveRequests.userId,
        from: leaveRequests.fromDate,
        to: leaveRequests.toDate,
      });
    if (!row) throw new ApiError(409, 'NOT_PENDING', 'This request was just decided');
    if (input.decision === 'approve') {
      await recomputeDays(tx, tenant.companyId, { from: row.from, to: row.to }, [row.userId]);
    }
    return findOne(tx, id);
  });
}

/**
 * Cancels leave. Workers: their own, while it is pending or has not started yet.
 * Admins and managers: any pending or approved leave; past days are recomputed.
 */
export async function cancelLeave(tenant: Tenant, userId: string, id: string): Promise<Leave> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const current = await findOne(tx, id);
    const [owner] = await tx
      .select({ userId: leaveRequests.userId })
      .from(leaveRequests)
      .where(eq(leaveRequests.id, id));
    const isStaff = tenant.role !== 'worker';
    if (!isStaff && owner?.userId !== userId) {
      throw new ApiError(404, ErrorCode.NOT_FOUND, 'Leave not found');
    }
    if (current.status !== 'pending' && current.status !== 'approved') {
      throw new ApiError(409, 'NOT_CANCELLABLE', `This leave is already ${current.status}`);
    }
    if (!isStaff && current.status === 'approved') {
      const today = localDate(new Date(), await companyTimezone(tx, tenant.companyId));
      if (current.from <= today) {
        throw new ApiError(
          409,
          'ALREADY_STARTED',
          'This leave has started. Ask your manager to change it.',
        );
      }
    }
    await tx
      .update(leaveRequests)
      .set({ status: 'cancelled' })
      .where(and(eq(leaveRequests.id, id), eq(leaveRequests.status, current.status)));
    if (current.status === 'approved') {
      await recomputeDays(tx, tenant.companyId, { from: current.from, to: current.to }, [
        owner!.userId,
      ]);
    }
    return findOne(tx, id);
  });
}

/* ---------- Balances ---------- */

/**
 * Each worker's balance per leave type for a year: quota (their own or the type's),
 * approved and pending days, and what is left. Workers see only their own.
 */
export async function listLeaveBalances(
  tenant: Tenant,
  userId: string,
  query: { year?: number; workerId?: string },
): Promise<LeaveBalanceListResponse> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const timezone = await companyTimezone(tx, tenant.companyId);
    const year = query.year ?? Number(localDate(new Date(), timezone).slice(0, 4));

    const workerConditions = [
      eq(memberships.role, 'worker'),
      eq(memberships.status, 'active'),
      isNull(memberships.deletedAt),
    ];
    if (tenant.role === 'worker') workerConditions.push(eq(memberships.userId, userId));
    else if (query.workerId) workerConditions.push(eq(memberships.id, query.workerId));
    const workers = await tx
      .select({
        membershipId: memberships.id,
        userId: memberships.userId,
        employeeCode: memberships.employeeCode,
        name: users.name,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(...workerConditions))
      .orderBy(asc(users.name));
    if (workers.length === 0) return { year, items: [] };
    const userIds = workers.map((w) => w.userId);

    const types = await tx
      .select({
        id: leaveTypes.id,
        name: leaveTypes.name,
        code: leaveTypes.code,
        yearlyQuotaUnits: leaveTypes.yearlyQuotaUnits,
      })
      .from(leaveTypes)
      .where(isNull(leaveTypes.deletedAt))
      .orderBy(asc(leaveTypes.name));

    const own = await tx
      .select({
        userId: leaveBalances.userId,
        leaveTypeId: leaveBalances.leaveTypeId,
        quotaUnits: leaveBalances.quotaUnits,
      })
      .from(leaveBalances)
      .where(
        and(
          eq(leaveBalances.year, year),
          isNull(leaveBalances.deletedAt),
          inArray(leaveBalances.userId, userIds),
        ),
      );
    const ownQuota = new Map(own.map((o) => [`${o.userId}|${o.leaveTypeId}`, o.quotaUnits]));

    const sums = await tx
      .select({
        userId: leaveRequests.userId,
        leaveTypeId: leaveRequests.leaveTypeId,
        status: leaveRequests.status,
        units: sql<number>`coalesce(sum(${leaveRequests.units}), 0)::int`,
      })
      .from(leaveRequests)
      .where(
        and(
          inArray(leaveRequests.userId, userIds),
          inArray(leaveRequests.status, ['approved', 'pending']),
          isNull(leaveRequests.deletedAt),
          gte(leaveRequests.fromDate, `${year}-01-01`),
          lte(leaveRequests.fromDate, `${year}-12-31`),
        ),
      )
      .groupBy(leaveRequests.userId, leaveRequests.leaveTypeId, leaveRequests.status);
    const sum = new Map(sums.map((s) => [`${s.userId}|${s.leaveTypeId}|${s.status}`, s.units]));

    const items: LeaveBalance[] = workers.flatMap((w) =>
      types.map((t) => {
        const key = `${w.userId}|${t.id}`;
        const adjusted = ownQuota.has(key);
        const quota = adjusted ? ownQuota.get(key)! : t.yearlyQuotaUnits;
        const used = sum.get(`${key}|approved`) ?? 0;
        const pending = sum.get(`${key}|pending`) ?? 0;
        return {
          workerId: w.membershipId,
          workerName: w.name,
          employeeCode: w.employeeCode,
          leaveTypeId: t.id,
          leaveTypeName: t.name,
          leaveTypeCode: t.code,
          quota: quota === null ? null : toDays(quota),
          adjusted,
          used: toDays(used),
          pending: toDays(pending),
          available: quota === null ? null : toDays(quota - used - pending),
        };
      }),
    );
    return { year, items };
  });
}

/** Admins set one worker's quota for a type and year (e.g. days carried over). */
export async function setLeaveBalance(
  tenant: Tenant,
  input: SetLeaveBalanceRequest,
): Promise<LeaveBalance> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const worker = await findWorker(tx, input.workerId);
    const type = await findLeaveType(tx, input.leaveTypeId);
    await tx
      .insert(leaveBalances)
      .values({
        companyId: tenant.companyId,
        userId: worker.userId,
        leaveTypeId: type.id,
        year: input.year,
        quotaUnits: toUnits(input.days),
      })
      .onConflictDoUpdate({
        target: [
          leaveBalances.companyId,
          leaveBalances.userId,
          leaveBalances.leaveTypeId,
          leaveBalances.year,
        ],
        set: { quotaUnits: toUnits(input.days), deletedAt: null, updatedAt: sql`now()` },
      });
    const b = await unitBalance(tx, worker.userId, type, input.year);
    const [person] = await tx
      .select({ name: users.name, employeeCode: memberships.employeeCode })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.id, worker.membershipId));
    return {
      workerId: worker.membershipId,
      workerName: person?.name ?? '',
      employeeCode: person?.employeeCode ?? null,
      leaveTypeId: type.id,
      leaveTypeName: type.name,
      leaveTypeCode: type.code,
      quota: b.quota === null ? null : toDays(b.quota),
      adjusted: b.adjusted,
      used: toDays(b.used),
      pending: toDays(b.pending),
      available: b.quota === null ? null : toDays(b.quota - b.used - b.pending),
    };
  });
}
