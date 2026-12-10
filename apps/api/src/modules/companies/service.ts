import { randomBytes } from 'node:crypto';
import { companies, inArray, leaveTypes, memberships, shifts, type Tx } from '@workforce/db';
import type { CreateCompanyRequest, CreateCompanyResponse } from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';

const TRIAL_DAYS = 14;

/** Same as migration 0018 gives existing companies. */
const DEFAULT_LEAVE_TYPES = [
  { name: 'Casual leave', code: 'CL', yearlyQuotaUnits: 24, paid: true },
  { name: 'Sick leave', code: 'SL', yearlyQuotaUnits: 24, paid: true },
  { name: 'Leave without pay', code: 'LWP', yearlyQuotaUnits: null, paid: false },
];

/** "Acme Builders Pvt. Ltd." → "acme-builders-pvt-ltd" (max 40 chars). */
export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug || 'company';
}

/** First free slug among base, base-2 … base-9, else base-<random>. */
async function uniqueSlug(tx: Tx, base: string): Promise<string> {
  const candidates = [base, ...Array.from({ length: 8 }, (_, i) => `${base}-${i + 2}`)];
  const taken = new Set(
    (
      await tx
        .select({ slug: companies.slug })
        .from(companies)
        .where(inArray(companies.slug, candidates))
    ).map((r) => r.slug),
  );
  return candidates.find((c) => !taken.has(c)) ?? `${base}-${randomBytes(3).toString('hex')}`;
}

function isUniqueViolation(error: unknown): boolean {
  const cause = (error as { cause?: { code?: string } } | null)?.cause;
  return cause?.code === '23505';
}

/**
 * Creates a company on a trial and makes `userId` its admin, in one transaction.
 * System work on `db`: the company doesn't exist yet, so there is no tenant to run in.
 */
export async function createCompany(
  userId: string,
  input: CreateCompanyRequest,
): Promise<CreateCompanyResponse> {
  const base = slugify(input.name);

  // Two sign-ups racing for the same slug: the loser retries with a fresh one.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.transaction(async (tx) => {
        const slug = await uniqueSlug(tx, base);
        const [company] = await tx
          .insert(companies)
          .values({
            name: input.name,
            slug,
            timezone: input.timezone,
            status: 'trial',
            trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000),
          })
          .returning();
        const [membership] = await tx
          .insert(memberships)
          .values({ companyId: company!.id, userId, role: 'admin' })
          .returning({ id: memberships.id, role: memberships.role });
        // Every company starts with a default shift, so lateness works from day one (D-134).
        await tx.insert(shifts).values({
          companyId: company!.id,
          name: 'General',
          startTime: '09:00',
          endTime: '18:00',
          isDefault: true,
        });
        // ...and the default leave types (D-145); amounts are half-day units.
        await tx
          .insert(leaveTypes)
          .values(DEFAULT_LEAVE_TYPES.map((t) => ({ ...t, companyId: company!.id })));

        return {
          company: {
            id: company!.id,
            name: company!.name,
            slug: company!.slug,
            timezone: company!.timezone,
            currency: company!.currency,
            status: company!.status,
            trialEndsAt: company!.trialEndsAt?.toISOString() ?? null,
          },
          membership: membership!,
        };
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new ApiError(409, ErrorCode.CONFLICT, 'Could not create the company, please try again');
}
