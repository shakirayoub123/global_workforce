import {
  and,
  asc,
  companies,
  eq,
  gte,
  holidays,
  isNull,
  lte,
  withTenant,
  type Tx,
} from '@workforce/db';
import type { CreateHolidayRequest, Holiday, HolidayListResponse } from '@workforce/validators';
import { db } from '../../lib/db.ts';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import type { Tenant } from '../../lib/tenant.ts';
import { recomputeDays } from '../attendance/days-service.ts';

const holidayColumns = {
  id: holidays.id,
  date: holidays.date,
  name: holidays.name,
  createdAt: holidays.createdAt,
};

const toHoliday = (row: { id: string; date: string; name: string; createdAt: Date }): Holiday => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
});

const isUniqueViolation = (error: unknown) =>
  (error as { cause?: { code?: string } } | null)?.cause?.code === '23505';

async function currentYear(tx: Tx, companyId: string): Promise<number> {
  const [company] = await tx
    .select({ timezone: companies.timezone })
    .from(companies)
    .where(eq(companies.id, companyId));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: company?.timezone ?? 'UTC' }).format(
    new Date(),
  );
  return Number(today.slice(0, 4));
}

/** The company's holidays in a calendar year (default: this year), by date. */
export async function listHolidays(tenant: Tenant, year?: number): Promise<HolidayListResponse> {
  return withTenant(db, tenant.companyId, async (tx) => {
    const y = year ?? (await currentYear(tx, tenant.companyId));
    const rows = await tx
      .select(holidayColumns)
      .from(holidays)
      .where(
        and(
          isNull(holidays.deletedAt),
          gte(holidays.date, `${y}-01-01`),
          lte(holidays.date, `${y}-12-31`),
        ),
      )
      .orderBy(asc(holidays.date));
    return { year: y, items: rows.map(toHoliday) };
  });
}

export async function createHoliday(tenant: Tenant, input: CreateHolidayRequest): Promise<Holiday> {
  try {
    return await withTenant(db, tenant.companyId, async (tx) => {
      const [row] = await tx
        .insert(holidays)
        .values({ companyId: tenant.companyId, date: input.date, name: input.name })
        .returning(holidayColumns);
      // A holiday added for a past day changes that day for everyone (only past days are stored).
      await recomputeDays(tx, tenant.companyId, { from: input.date, to: input.date });
      return toHoliday(row!);
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ApiError(409, 'HOLIDAY_EXISTS', 'There is already a holiday on this date');
    }
    throw error;
  }
}

/** Soft delete. */
export async function deleteHoliday(tenant: Tenant, id: string): Promise<void> {
  await withTenant(db, tenant.companyId, async (tx) => {
    const [row] = await tx
      .update(holidays)
      .set({ deletedAt: new Date() })
      .where(and(eq(holidays.id, id), isNull(holidays.deletedAt)))
      .returning({ id: holidays.id, date: holidays.date });
    if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Holiday not found');
    await recomputeDays(tx, tenant.companyId, { from: row.date, to: row.date });
  });
}
