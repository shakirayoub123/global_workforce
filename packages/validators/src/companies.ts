import { z } from 'zod';
import { membershipRoleSchema } from './me.ts';

/** True for IANA time zone names the runtime knows, e.g. "Asia/Kolkata". */
export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

/** Kept in step with the `company_status` enum in @workforce/db. */
export const companyStatusSchema = z
  .enum(['trial', 'active', 'suspended', 'cancelled'])
  .meta({ id: 'CompanyStatus' });

export const createCompanyRequestSchema = z
  .object({
    name: z.string().trim().min(2, 'At least 2 characters').max(100, 'At most 100 characters'),
    timezone: z
      .string()
      .refine(isValidTimeZone, 'Unknown time zone')
      .default(DEFAULT_TIME_ZONE)
      .meta({ description: 'IANA time zone for shifts, lateness and payroll' }),
  })
  .meta({ id: 'CreateCompanyRequest' });

export const companySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    /** Unique, URL-safe; workers will type it as their company code. */
    slug: z.string(),
    timezone: z.string(),
    currency: z.string(),
    status: companyStatusSchema,
    trialEndsAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'Company' });

export const createCompanyResponseSchema = z
  .object({
    company: companySchema,
    membership: z.object({ id: z.uuid(), role: membershipRoleSchema }),
  })
  .meta({ id: 'CreateCompanyResponse' });

export type CreateCompanyRequest = z.infer<typeof createCompanyRequestSchema>;
export type Company = z.infer<typeof companySchema>;
export type CreateCompanyResponse = z.infer<typeof createCompanyResponseSchema>;
