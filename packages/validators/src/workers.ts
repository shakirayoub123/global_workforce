import { z } from 'zod';

/**
 * Workers have no email. Their user row gets a placeholder address on this reserved
 * domain (RFC 2606), which can never receive mail or sign in with a password.
 */
export const WORKER_EMAIL_DOMAIN = 'workers.invalid';

/** Pay rate basis for a worker (plan §6.7). */
export const workerPayTypeSchema = z.enum(['daily', 'monthly']);
export type WorkerPayType = z.infer<typeof workerPayTypeSchema>;

export const isWorkerPlaceholderEmail = (email: string) =>
  email.toLowerCase().endsWith(`@${WORKER_EMAIL_DOMAIN}`);

/** Wrong PINs in a row before the PIN locks (plan §11). */
export const PIN_MAX_ATTEMPTS = 5;

/** Employee code, unique within a company. Case-insensitive: stored upper-case. */
export const employeeCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{0,19}$/, 'Use 1–20 letters, digits or dashes');

const PIN_FORMAT = /^\d{4,6}$/;

function isGuessable(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true; // 0000, 111111
  const digits = [...pin].map(Number);
  const steps = digits.slice(1).map((d, i) => d - digits[i]!);
  return steps.every((s) => s === 1) || steps.every((s) => s === -1); // 1234, 9876
}

/** A new PIN set by an admin: 4–6 digits, not trivially guessable. */
export const newPinSchema = z
  .string()
  .regex(PIN_FORMAT, 'PIN must be 4–6 digits')
  .refine((pin) => !isGuessable(pin), 'Choose a PIN that is harder to guess');

export const createWorkerRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    employeeCode: employeeCodeSchema,
    pin: newPinSchema,
  })
  .meta({ id: 'CreateWorkerRequest' });

export const resetPinRequestSchema = z
  .object({ pin: newPinSchema })
  .meta({ id: 'ResetPinRequest' });

/** Worker sign-in: company code (the company's slug), employee code and PIN. */
export const pinLoginRequestSchema = z
  .object({
    companyCode: z.string().trim().toLowerCase().min(1).max(60),
    employeeCode: employeeCodeSchema,
    pin: z.string().regex(PIN_FORMAT, 'PIN must be 4–6 digits'),
  })
  .meta({ id: 'PinLoginRequest' });

export type CreateWorkerRequest = z.infer<typeof createWorkerRequestSchema>;
export type PinLoginRequest = z.infer<typeof pinLoginRequestSchema>;

/**
 * A worker's extra fields (plan §5, §6.5). Bank details, skills and documents
 * come in later S2 steps. `rateMinor` is money in the company's currency's
 * minor unit (paise for INR), kept as a string to survive JSON transit of
 * values larger than `Number.MAX_SAFE_INTEGER`.
 */
const INDIAN_PHONE = /^\+?[0-9][0-9 -]{5,19}$/;

export const workerProfileSchema = z
  .object({
    phone: z.string().nullable(),
    dateOfBirth: z.iso.date().nullable(),
    address: z.string().nullable(),
    payType: workerPayTypeSchema,
    rateMinor: z.string().regex(/^\d+$/, 'Rate must be a whole number of paise'),
    emergencyContactName: z.string().nullable(),
    emergencyContactPhone: z.string().nullable(),
    /** The worker's own shift; null means the company's default shift. */
    shiftId: z.uuid().nullable(),
  })
  .meta({ id: 'WorkerProfile' });

export type WorkerProfile = z.infer<typeof workerProfileSchema>;

/** A worker as listed on /workers: member fields plus the profile summary. */
export const workerSchema = z
  .object({
    id: z.uuid().meta({ description: 'Membership id' }),
    userId: z.uuid(),
    name: z.string(),
    employeeCode: z.string().nullable(),
    status: z.enum(['invited', 'active', 'disabled']),
    pinLocked: z.boolean(),
    joinedAt: z.iso.datetime(),
    profile: workerProfileSchema,
  })
  .meta({ id: 'Worker' });

export type Worker = z.infer<typeof workerSchema>;

export const workerListResponseSchema = z
  .object({ items: z.array(workerSchema) })
  .meta({ id: 'WorkerList' });

export const workerIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Membership id' }),
});

/**
 * Admin updates a worker's profile. Every field is optional so callers can
 * change one thing at a time; nullable fields accept null to clear them.
 */
export const updateWorkerProfileRequestSchema = z
  .object({
    phone: z
      .string()
      .trim()
      .regex(INDIAN_PHONE, 'Enter a valid phone number')
      .nullable()
      .optional(),
    dateOfBirth: z.iso.date().nullable().optional(),
    address: z.string().trim().max(500).nullable().optional(),
    payType: workerPayTypeSchema.optional(),
    rateMinor: z.string().regex(/^\d+$/, 'Rate must be a whole number of paise').optional(),
    emergencyContactName: z.string().trim().max(100).nullable().optional(),
    emergencyContactPhone: z
      .string()
      .trim()
      .regex(INDIAN_PHONE, 'Enter a valid phone number')
      .nullable()
      .optional(),
    /** A shift of this company, or null for the company default. */
    shiftId: z.uuid().nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change')
  .meta({ id: 'UpdateWorkerProfileRequest' });

export type UpdateWorkerProfileRequest = z.infer<typeof updateWorkerProfileRequestSchema>;

/* ---------- Bulk import (plan §6.5: POST /workers/import) ---------- */

/**
 * One row of an uploaded worker import. The client parses the XLSX/CSV and
 * sends a JSON array; the server validates the exact same schema again before
 * writing anything.
 */
export const importWorkerRowSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    employeeCode: employeeCodeSchema,
    /** Optional. If missing, the server generates a 4-digit PIN. */
    pin: newPinSchema.optional(),
    phone: z.string().trim().max(32).nullable().optional(),
    payType: workerPayTypeSchema.optional(),
    /** Minor units (paise), as a decimal string — same as the profile schema. */
    rateMinor: z.string().regex(/^\d+$/, 'Rate must be a whole number of paise').optional(),
  })
  .meta({ id: 'ImportWorkerRow' });

export type ImportWorkerRow = z.infer<typeof importWorkerRowSchema>;

export const importWorkersRequestSchema = z
  .object({
    /** The rows the admin confirmed in the preview. At least one, at most 500. */
    workers: z.array(importWorkerRowSchema).min(1).max(500),
  })
  .meta({ id: 'ImportWorkersRequest' });

export type ImportWorkersRequest = z.infer<typeof importWorkersRequestSchema>;

/** One created worker with the PIN the admin needs to hand over. */
export const importedWorkerSchema = z
  .object({
    membershipId: z.uuid(),
    name: z.string(),
    employeeCode: z.string(),
    /** The PIN as created — either what the admin supplied, or the server's generated one. */
    pin: z.string(),
  })
  .meta({ id: 'ImportedWorker' });

export type ImportedWorker = z.infer<typeof importedWorkerSchema>;

/** One row that couldn't be created, with the reason. */
export const importFailureSchema = z
  .object({
    /** 0-based index in the submitted `workers` array. */
    row: z.number().int().min(0),
    name: z.string(),
    employeeCode: z.string(),
    code: z.string(),
    message: z.string(),
  })
  .meta({ id: 'ImportWorkerFailure' });

export type ImportWorkerFailure = z.infer<typeof importFailureSchema>;

export const importWorkersResponseSchema = z
  .object({
    created: z.array(importedWorkerSchema),
    failed: z.array(importFailureSchema),
  })
  .meta({ id: 'ImportWorkersResponse' });

export type ImportWorkersResponse = z.infer<typeof importWorkersResponseSchema>;
