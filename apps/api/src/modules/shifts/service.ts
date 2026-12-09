import {
  and,
  asc,
  count,
  desc,
  eq,
  isNull,
  ne,
  shifts,
  withTenant,
  workerProfiles,
  type Tx,
} from '@workforce/db';
import {
  minutesOfDay,
  type CreateShiftRequest,
  type Shift,
  type UpdateShiftRequest,
} from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import type { Tenant } from '../../lib/tenant.ts';

const shiftColumns = {
  id: shifts.id,
  name: shifts.name,
  startTime: shifts.startTime,
  endTime: shifts.endTime,
  graceMinutes: shifts.graceMinutes,
  halfDayMinutes: shifts.halfDayMinutes,
  weeklyOff: shifts.weeklyOff,
  isDefault: shifts.isDefault,
  createdAt: shifts.createdAt,
};

type ShiftRow = {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  graceMinutes: number;
  halfDayMinutes: number;
  weeklyOff: number[];
  isDefault: boolean;
  createdAt: Date;
};

/** Postgres returns `time` as "HH:MM:SS"; the API speaks "HH:MM". */
const hhmm = (time: string) => time.slice(0, 5);

const toShift = (row: ShiftRow, workerCount: number): Shift => ({
  id: row.id,
  name: row.name,
  startTime: hhmm(row.startTime),
  endTime: hhmm(row.endTime),
  graceMinutes: row.graceMinutes,
  halfDayMinutes: row.halfDayMinutes,
  weeklyOff: row.weeklyOff,
  isDefault: row.isDefault,
  workerCount,
  createdAt: row.createdAt.toISOString(),
});

async function workerCounts(tx: Tx): Promise<Map<string, number>> {
  const rows = await tx
    .select({ shiftId: workerProfiles.shiftId, n: count() })
    .from(workerProfiles)
    .where(isNull(workerProfiles.deletedAt))
    .groupBy(workerProfiles.shiftId);
  return new Map(rows.filter((r) => r.shiftId).map((r) => [r.shiftId!, r.n]));
}

/** A live shift of the transaction's company, or a 404. */
export async function findShift(tx: Tx, id: string): Promise<ShiftRow> {
  const [row] = await tx
    .select(shiftColumns)
    .from(shifts)
    .where(and(eq(shifts.id, id), isNull(shifts.deletedAt)));
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Shift not found');
  return row;
}

async function shiftWithCount(tx: Tx, id: string): Promise<Shift> {
  const row = await findShift(tx, id);
  return toShift(row, (await workerCounts(tx)).get(id) ?? 0);
}

/** Every shift, the default first. */
export async function listShifts(tenant: Tenant): Promise<Shift[]> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const rows = await tx
      .select(shiftColumns)
      .from(shifts)
      .where(isNull(shifts.deletedAt))
      .orderBy(desc(shifts.isDefault), asc(shifts.name));
    const counts = await workerCounts(tx);
    return rows.map((r) => toShift(r, counts.get(r.id) ?? 0));
  });
}

/** Makes `id` the only default: the old default is cleared first (partial unique index). */
async function makeDefault(tx: Tx, id: string) {
  await tx
    .update(shifts)
    .set({ isDefault: false })
    .where(and(eq(shifts.isDefault, true), ne(shifts.id, id)));
  await tx.update(shifts).set({ isDefault: true }).where(eq(shifts.id, id));
}

export async function createShift(tenant: Tenant, input: CreateShiftRequest): Promise<Shift> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const [existingDefault] = await tx
      .select({ id: shifts.id })
      .from(shifts)
      .where(and(eq(shifts.isDefault, true), isNull(shifts.deletedAt)));
    const [row] = await tx
      .insert(shifts)
      .values({
        companyId: tenant.companyId,
        name: input.name,
        startTime: input.startTime,
        endTime: input.endTime,
        graceMinutes: input.graceMinutes,
        halfDayMinutes: input.halfDayMinutes,
        weeklyOff: input.weeklyOff,
        isDefault: false,
      })
      .returning({ id: shifts.id });
    // The company's first shift is the default whatever was asked.
    if (input.isDefault || !existingDefault) await makeDefault(tx, row!.id);
    return shiftWithCount(tx, row!.id);
  });
}

export async function updateShift(
  tenant: Tenant,
  id: string,
  change: UpdateShiftRequest,
): Promise<Shift> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const current = await findShift(tx, id);
    const start = change.startTime ?? hhmm(current.startTime);
    const end = change.endTime ?? hhmm(current.endTime);
    if (minutesOfDay(end) <= minutesOfDay(start)) {
      throw new ApiError(
        422,
        'SHIFT_ENDS_BEFORE_START',
        'The shift must end after it starts, on the same day',
      );
    }
    const patch: Partial<typeof shifts.$inferInsert> = {};
    if (change.name !== undefined) patch.name = change.name;
    if (change.startTime !== undefined) patch.startTime = change.startTime;
    if (change.endTime !== undefined) patch.endTime = change.endTime;
    if (change.graceMinutes !== undefined) patch.graceMinutes = change.graceMinutes;
    if (change.halfDayMinutes !== undefined) patch.halfDayMinutes = change.halfDayMinutes;
    if (change.weeklyOff !== undefined) patch.weeklyOff = change.weeklyOff;
    if (Object.keys(patch).length > 0) await tx.update(shifts).set(patch).where(eq(shifts.id, id));
    if (change.isDefault) await makeDefault(tx, id);
    return shiftWithCount(tx, id);
  });
}

/**
 * Soft-deletes a shift. The default can't be deleted (make another the default first);
 * its workers move to the default shift.
 */
export async function deleteShift(tenant: Tenant, id: string): Promise<void> {
  await withTenant(db, tenant.companyId, async (tx) => {
    const current = await findShift(tx, id);
    if (current.isDefault) {
      throw new ApiError(
        409,
        'DEFAULT_SHIFT',
        'This is the default shift. Make another shift the default first.',
      );
    }
    await tx.update(workerProfiles).set({ shiftId: null }).where(eq(workerProfiles.shiftId, id));
    await tx.update(shifts).set({ deletedAt: new Date() }).where(eq(shifts.id, id));
  });
}
