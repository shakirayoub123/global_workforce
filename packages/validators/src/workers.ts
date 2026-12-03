import { z } from 'zod';

/**
 * Workers have no email. Their user row gets a placeholder address on this reserved
 * domain (RFC 2606), which can never receive mail or sign in with a password.
 */
export const WORKER_EMAIL_DOMAIN = 'workers.invalid';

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
