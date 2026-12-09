import {
  and,
  asc,
  eq,
  isNull,
  memberships,
  users,
  withTenant,
  workerProfiles,
  type Tx,
} from '@workforce/db';
import type { UpdateWorkerProfileRequest, Worker } from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import type { Tenant } from '../../lib/tenant.ts';
import { findShift } from '../shifts/service.ts';

const workerColumns = {
  id: memberships.id,
  userId: memberships.userId,
  name: users.name,
  employeeCode: memberships.employeeCode,
  status: memberships.status,
  pinLockedAt: memberships.pinLockedAt,
  createdAt: memberships.createdAt,
  phone: workerProfiles.phone,
  dateOfBirth: workerProfiles.dateOfBirth,
  address: workerProfiles.address,
  payType: workerProfiles.payType,
  rateMinor: workerProfiles.rateMinor,
  emergencyContactName: workerProfiles.emergencyContactName,
  emergencyContactPhone: workerProfiles.emergencyContactPhone,
  shiftId: workerProfiles.shiftId,
};

type WorkerRow = {
  id: string;
  userId: string;
  name: string;
  employeeCode: string | null;
  status: 'invited' | 'active' | 'disabled';
  pinLockedAt: Date | null;
  createdAt: Date;
  phone: string | null;
  dateOfBirth: string | null;
  address: string | null;
  payType: 'daily' | 'monthly';
  rateMinor: bigint;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  shiftId: string | null;
};

function toWorker(row: WorkerRow): Worker {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    employeeCode: row.employeeCode,
    status: row.status,
    pinLocked: row.pinLockedAt !== null,
    joinedAt: row.createdAt.toISOString(),
    profile: {
      phone: row.phone,
      dateOfBirth: row.dateOfBirth,
      address: row.address,
      payType: row.payType,
      rateMinor: row.rateMinor.toString(),
      emergencyContactName: row.emergencyContactName,
      emergencyContactPhone: row.emergencyContactPhone,
      shiftId: row.shiftId,
    },
  };
}

function selectWorkers(tx: Tx) {
  return tx
    .select(workerColumns)
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(workerProfiles, eq(workerProfiles.membershipId, memberships.id))
    .$dynamic();
}

/** Every worker in the current company, by name. Small lists until S2.3 paging. */
export async function listWorkers(tenant: Tenant): Promise<Worker[]> {
  const rows = await withTenant(db, tenant.companyId, (tx) =>
    selectWorkers(tx)
      .where(and(eq(memberships.role, 'worker'), isNull(memberships.deletedAt)))
      .orderBy(asc(users.name)),
  );
  return rows.map(toWorker);
}

/** The worker with this membership id in the transaction's company, or a 404. */
export async function findWorker(tx: Tx, id: string): Promise<WorkerRow> {
  const [row] = await selectWorkers(tx).where(
    and(eq(memberships.id, id), eq(memberships.role, 'worker'), isNull(memberships.deletedAt)),
  );
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Worker not found');
  return row;
}

export async function getWorker(tenant: Tenant, id: string): Promise<Worker> {
  return toWorker(await withTenant(db, tenant.companyId, (tx) => findWorker(tx, id)));
}

/** Admin edits a worker's profile. Nullable fields accept null to clear them. */
export async function updateWorkerProfile(
  tenant: Tenant,
  id: string,
  change: UpdateWorkerProfileRequest,
): Promise<Worker> {
  return withTenant(db, tenant.companyId, async (tx) => {
    await findWorker(tx, id); // 404 if not a worker in this company
    const patch: Record<string, unknown> = {};
    if ('phone' in change) patch.phone = change.phone ?? null;
    if ('dateOfBirth' in change) patch.dateOfBirth = change.dateOfBirth ?? null;
    if ('address' in change) patch.address = change.address ?? null;
    if ('payType' in change) patch.payType = change.payType;
    if ('rateMinor' in change) patch.rateMinor = BigInt(change.rateMinor!);
    if ('emergencyContactName' in change)
      patch.emergencyContactName = change.emergencyContactName ?? null;
    if ('emergencyContactPhone' in change)
      patch.emergencyContactPhone = change.emergencyContactPhone ?? null;
    if ('shiftId' in change) {
      if (change.shiftId) await findShift(tx, change.shiftId); // 404 for another company's
      patch.shiftId = change.shiftId ?? null;
    }
    await tx.update(workerProfiles).set(patch).where(eq(workerProfiles.membershipId, id));
    return toWorker(await findWorker(tx, id));
  });
}
