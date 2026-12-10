import { and, asc, eq, isNull, leaveTypes, withTenant, type Tx } from '@workforce/db';
import type {
  CreateLeaveTypeRequest,
  LeaveType,
  UpdateLeaveTypeRequest,
} from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import type { Tenant } from '../../lib/tenant.ts';

/** Days ↔ half-day units (the database stores units so half-days stay whole numbers). */
export const toUnits = (days: number) => Math.round(days * 2);
export const toDays = (units: number) => units / 2;

const isUniqueViolation = (error: unknown) =>
  (error as { cause?: { code?: string } } | null)?.cause?.code === '23505';

const codeTaken = () =>
  new ApiError(409, 'CODE_TAKEN', 'Another leave type already uses this code');

const columns = {
  id: leaveTypes.id,
  name: leaveTypes.name,
  code: leaveTypes.code,
  yearlyQuotaUnits: leaveTypes.yearlyQuotaUnits,
  paid: leaveTypes.paid,
  createdAt: leaveTypes.createdAt,
};

type Row = {
  id: string;
  name: string;
  code: string;
  yearlyQuotaUnits: number | null;
  paid: boolean;
  createdAt: Date;
};

const toLeaveType = (r: Row): LeaveType => ({
  id: r.id,
  name: r.name,
  code: r.code,
  yearlyDays: r.yearlyQuotaUnits === null ? null : toDays(r.yearlyQuotaUnits),
  paid: r.paid,
  createdAt: r.createdAt.toISOString(),
});

/** A live leave type of the transaction's company, or a 404. */
export async function findLeaveType(tx: Tx, id: string): Promise<Row> {
  const [row] = await tx
    .select(columns)
    .from(leaveTypes)
    .where(and(eq(leaveTypes.id, id), isNull(leaveTypes.deletedAt)));
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Leave type not found');
  return row;
}

/** Everyone in the company may read the types (workers pick one when asking for leave). */
export async function listLeaveTypes(tenant: Tenant): Promise<LeaveType[]> {
  return withTenant(db, tenant.companyId, async (tx) =>
    (
      await tx
        .select(columns)
        .from(leaveTypes)
        .where(isNull(leaveTypes.deletedAt))
        .orderBy(asc(leaveTypes.name))
    ).map(toLeaveType),
  );
}

export async function createLeaveType(
  tenant: Tenant,
  input: CreateLeaveTypeRequest,
): Promise<LeaveType> {
  try {
    return await withTenant(db, tenant.companyId, async (tx) => {
      const [row] = await tx
        .insert(leaveTypes)
        .values({
          companyId: tenant.companyId,
          name: input.name,
          code: input.code,
          yearlyQuotaUnits: input.yearlyDays === null ? null : toUnits(input.yearlyDays),
          paid: input.paid,
        })
        .returning(columns);
      return toLeaveType(row!);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw codeTaken();
    throw error;
  }
}

/**
 * Changes a type. A new yearly quota applies to every worker without their own quota,
 * for every year, including leave already taken (balances are counted, not stored).
 */
export async function updateLeaveType(
  tenant: Tenant,
  id: string,
  change: UpdateLeaveTypeRequest,
): Promise<LeaveType> {
  try {
    return await withTenant(db, tenant.companyId, async (tx) => {
      await findLeaveType(tx, id);
      const patch: Partial<typeof leaveTypes.$inferInsert> = {};
      if (change.name !== undefined) patch.name = change.name;
      if (change.code !== undefined) patch.code = change.code;
      if (change.paid !== undefined) patch.paid = change.paid;
      if (change.yearlyDays !== undefined) {
        patch.yearlyQuotaUnits = change.yearlyDays === null ? null : toUnits(change.yearlyDays);
      }
      await tx.update(leaveTypes).set(patch).where(eq(leaveTypes.id, id));
      return toLeaveType(await findLeaveType(tx, id));
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw codeTaken();
    throw error;
  }
}

/**
 * Soft-deletes a type: no new requests can use it. Requests and attendance days already
 * made with it keep it, so history and payroll stay as they were.
 */
export async function deleteLeaveType(tenant: Tenant, id: string): Promise<void> {
  await withTenant(db, tenant.companyId, async (tx) => {
    await findLeaveType(tx, id);
    await tx.update(leaveTypes).set({ deletedAt: new Date() }).where(eq(leaveTypes.id, id));
  });
}
