import { randomBytes } from 'node:crypto';
import { memberships, newId, users, workerProfiles } from '@workforce/db';
import {
  WORKER_EMAIL_DOMAIN,
  type ImportWorkerFailure,
  type ImportWorkerRow,
  type ImportWorkersRequest,
  type ImportWorkersResponse,
  type ImportedWorker,
} from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { hashPin } from '../../lib/pin.ts';
import type { Tenant } from '../../lib/tenant.ts';

/** Four-digit PINs that aren't trivially guessable (same rule as `newPinSchema`). */
function randomPin(): string {
  for (;;) {
    const n = (randomBytes(2).readUInt16BE(0) % 10_000).toString().padStart(4, '0');
    if (/^(\d)\1+$/.test(n)) continue;
    const d = [...n].map(Number);
    const steps = d.slice(1).map((x, i) => x - d[i]!);
    if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) continue;
    return n;
  }
}

const isUniqueViolation = (error: unknown) =>
  (error as { cause?: { code?: string } } | null)?.cause?.code === '23505';

/**
 * Bulk-create workers from the parsed upload (plan §6.5). System work, like the
 * single-worker create: runs on `db`, inside the row's own transaction, for the
 * company the tenant middleware already authorised. One row's failure never
 * rolls back another row.
 */
export async function importWorkers(
  tenant: Tenant,
  input: ImportWorkersRequest,
): Promise<ImportWorkersResponse> {
  const created: ImportedWorker[] = [];
  const failed: ImportWorkerFailure[] = [];

  // Catch in-file duplicates before we even hit the DB — gives a nicer error.
  const seenCodes = new Set<string>();
  for (let i = 0; i < input.workers.length; i++) {
    const row = input.workers[i]!;
    if (seenCodes.has(row.employeeCode)) {
      failed.push({
        row: i,
        name: row.name,
        employeeCode: row.employeeCode,
        code: 'DUPLICATE_IN_FILE',
        message: `Employee code ${row.employeeCode} appears more than once in the upload.`,
      });
      continue;
    }
    seenCodes.add(row.employeeCode);

    try {
      const outcome = await createOne(tenant, row);
      created.push(outcome);
    } catch (error) {
      failed.push(describeFailure(i, row, error));
    }
  }

  return { created, failed };
}

async function createOne(tenant: Tenant, row: ImportWorkerRow): Promise<ImportedWorker> {
  const pin = row.pin ?? randomPin();
  const pinHash = await hashPin(pin);
  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        id: newId(),
        name: row.name,
        email: `worker-${randomBytes(12).toString('hex')}@${WORKER_EMAIL_DOMAIN}`,
      })
      .returning({ id: users.id });
    const [membership] = await tx
      .insert(memberships)
      .values({
        companyId: tenant.companyId,
        userId: user!.id,
        role: 'worker',
        employeeCode: row.employeeCode,
        pinHash,
      })
      .returning({ id: memberships.id });
    await tx.insert(workerProfiles).values({
      companyId: tenant.companyId,
      membershipId: membership!.id,
      phone: row.phone ?? null,
      payType: row.payType ?? 'daily',
      ...(row.rateMinor ? { rateMinor: BigInt(row.rateMinor) } : {}),
    });
    return {
      membershipId: membership!.id,
      name: row.name,
      employeeCode: row.employeeCode,
      pin,
    };
  });
}

function describeFailure(index: number, row: ImportWorkerRow, error: unknown): ImportWorkerFailure {
  if (isUniqueViolation(error)) {
    return {
      row: index,
      name: row.name,
      employeeCode: row.employeeCode,
      code: 'EMPLOYEE_CODE_TAKEN',
      message: `Employee code ${row.employeeCode} is already used in this company.`,
    };
  }
  return {
    row: index,
    name: row.name,
    employeeCode: row.employeeCode,
    code: 'UNKNOWN',
    message: error instanceof Error ? error.message : 'Something went wrong adding this worker.',
  };
}
