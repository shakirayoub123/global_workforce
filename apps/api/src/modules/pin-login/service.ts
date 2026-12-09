import { and, companies, eq, isNull, memberships } from '@workforce/db';
import { PIN_MAX_ATTEMPTS, type PinLoginRequest } from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError } from '../../lib/errors.ts';
import { verifyPin, verifyPinDummy } from '../../lib/pin.ts';

const invalid = () =>
  new ApiError(401, 'INVALID_CREDENTIALS', 'Wrong company code, employee code or PIN.');
const locked = () =>
  new ApiError(403, 'PIN_LOCKED', 'Too many wrong PINs. Ask your admin to set a new PIN for you.');

type Outcome =
  | { ok: true; userId: string; companyId: string; status: string; companyStatus: string }
  | { ok: false; error: ApiError };

/**
 * Checks a worker's company code + employee code + PIN and returns who they are.
 * System work on `db`: nobody is signed in yet. After PIN_MAX_ATTEMPTS wrong PINs in
 * a row the PIN locks until an admin sets a new one. Unknown codes and wrong PINs get
 * the same error (and take the same time), so codes can't be discovered by guessing.
 */
export async function verifyWorkerPin(
  input: PinLoginRequest,
): Promise<{ userId: string; companyId: string }> {
  // The failure counter must be saved even when the login fails, so the transaction
  // returns an outcome and the error is thrown after it commits.
  const outcome = await db.transaction(async (tx): Promise<Outcome> => {
    const [row] = await tx
      .select({
        id: memberships.id,
        userId: memberships.userId,
        companyId: memberships.companyId,
        status: memberships.status,
        pinHash: memberships.pinHash,
        pinFailedAttempts: memberships.pinFailedAttempts,
        pinLockedAt: memberships.pinLockedAt,
        companyStatus: companies.status,
      })
      .from(memberships)
      .innerJoin(companies, eq(companies.id, memberships.companyId))
      .where(
        and(
          eq(companies.slug, input.companyCode),
          eq(memberships.employeeCode, input.employeeCode),
          eq(memberships.role, 'worker'),
          isNull(memberships.deletedAt),
        ),
      )
      .for('update', { of: memberships });

    if (!row?.pinHash) {
      await verifyPinDummy(input.pin);
      return { ok: false, error: invalid() };
    }
    if (row.pinLockedAt) return { ok: false, error: locked() };

    if (!(await verifyPin(input.pin, row.pinHash))) {
      const attempts = row.pinFailedAttempts + 1;
      const lockNow = attempts >= PIN_MAX_ATTEMPTS;
      await tx
        .update(memberships)
        .set({ pinFailedAttempts: attempts, pinLockedAt: lockNow ? new Date() : null })
        .where(eq(memberships.id, row.id));
      return { ok: false, error: lockNow ? locked() : invalid() };
    }

    if (row.pinFailedAttempts > 0) {
      await tx.update(memberships).set({ pinFailedAttempts: 0 }).where(eq(memberships.id, row.id));
    }
    return { ok: true, ...row };
  });

  if (!outcome.ok) throw outcome.error;
  // Checked only after a correct PIN, so these don't reveal anything to a guesser.
  if (outcome.status !== 'active') {
    throw new ApiError(403, 'MEMBER_DISABLED', 'Your access was removed. Ask your admin.');
  }
  if (outcome.companyStatus === 'suspended' || outcome.companyStatus === 'cancelled') {
    throw new ApiError(403, 'COMPANY_INACTIVE', 'This company is not active.');
  }
  return { userId: outcome.userId, companyId: outcome.companyId };
}
