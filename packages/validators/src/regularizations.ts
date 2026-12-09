import { z } from 'zod';
import { dayStatusSchema } from './attendance.ts';
import { minutesOfDay, timeOfDaySchema } from './calendar.ts';

/* ---------- Regularisation (plan §6.4: POST /regularizations, /:id/decision) ---------- */

/** How far back a worker may ask for a fix, in days. Staff can fix any past day. */
export const REGULARIZATION_WINDOW_DAYS = 30;

export const regularizationStatusSchema = z
  .enum(['pending', 'approved', 'rejected', 'cancelled'])
  .meta({ id: 'RegularizationStatus' });
export type RegularizationStatus = z.infer<typeof regularizationStatusSchema>;

export const regularizationSchema = z
  .object({
    id: z.uuid(),
    /** Membership id of the worker whose day it is. */
    workerId: z.uuid(),
    workerName: z.string(),
    employeeCode: z.string().nullable(),
    date: z.iso.date(),
    /** Corrected first check-in, if the request sets one. */
    checkInAt: z.iso.datetime().nullable(),
    /** Corrected last check-out, if the request sets one. */
    checkOutAt: z.iso.datetime().nullable(),
    reason: z.string(),
    status: regularizationStatusSchema,
    requestedByName: z.string(),
    /** True when staff entered the fix themselves (approved at once). */
    byStaff: z.boolean(),
    decidedByName: z.string().nullable(),
    decidedAt: z.iso.datetime().nullable(),
    /** The approver's note; always present on a rejection. */
    decisionNote: z.string().nullable(),
    /** The day's status now (after any approved fix), if computed. */
    dayStatus: dayStatusSchema.nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Regularization' });

export type Regularization = z.infer<typeof regularizationSchema>;

export const regularizationListQuerySchema = z.object({
  status: regularizationStatusSchema.optional(),
  /** One worker (membership id). Workers always get only their own. */
  workerId: z.uuid().optional(),
});

export const regularizationListResponseSchema = z
  .object({ items: z.array(regularizationSchema) })
  .meta({ id: 'RegularizationList' });

export const createRegularizationRequestSchema = z
  .object({
    /** A past local date. */
    date: z.iso.date(),
    /** Local time ("HH:MM") the worker actually started, if the record is wrong or missing. */
    checkIn: timeOfDaySchema.optional(),
    /** Local time the worker actually left. */
    checkOut: timeOfDaySchema.optional(),
    reason: z.string().trim().min(5, 'Say briefly what happened').max(500),
    /** Staff only: fix this worker's day directly (approved at once). */
    workerId: z.uuid().optional(),
  })
  .refine((v) => v.checkIn || v.checkOut, {
    message: 'Give the check-in time, the check-out time, or both',
    path: ['checkIn'],
  })
  .refine((v) => !v.checkIn || !v.checkOut || minutesOfDay(v.checkOut) > minutesOfDay(v.checkIn), {
    message: 'Check-out must be after check-in',
    path: ['checkOut'],
  })
  .meta({ id: 'CreateRegularizationRequest' });

export type CreateRegularizationRequest = z.infer<typeof createRegularizationRequestSchema>;

export const regularizationDecisionRequestSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    note: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.decision === 'approve' || (v.note && v.note.length >= 3), {
    message: 'Tell the worker why it is rejected',
    path: ['note'],
  })
  .meta({ id: 'RegularizationDecisionRequest' });

export type RegularizationDecisionRequest = z.infer<typeof regularizationDecisionRequestSchema>;

export const regularizationIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Regularization id' }),
});
