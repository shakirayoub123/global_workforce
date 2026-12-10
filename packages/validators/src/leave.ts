import { z } from 'zod';

/* ---------- Leave (plan §6.4: leave types, yearly balances, half-days, approvals) ---------- */

/** How far back a worker may ask for leave (e.g. sick leave after the fact), in days. */
export const LEAVE_BACKDATE_DAYS = 30;

/** A number of days in half-day steps (1, 1.5, 12 …). Stored as half-day units. */
export const leaveDaysSchema = z.number().min(0).max(366).multipleOf(0.5, 'Use whole or half days');

/* ---------- Leave types ---------- */

export const leaveTypeSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    /** Short label shown in grids, e.g. "CL". Unique in the company. */
    code: z.string(),
    /** Days each worker gets per calendar year; `null` means no limit (e.g. unpaid leave). */
    yearlyDays: leaveDaysSchema.nullable(),
    /** Paid leave counts as a paid day in payroll (S7). */
    paid: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'LeaveType' });

export type LeaveType = z.infer<typeof leaveTypeSchema>;

export const leaveTypeListResponseSchema = z
  .object({ items: z.array(leaveTypeSchema) })
  .meta({ id: 'LeaveTypeList' });

const leaveTypeFields = {
  name: z.string().trim().min(2).max(60),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9]{0,5}$/, 'Use 1–6 letters or digits, starting with a letter'),
  yearlyDays: leaveDaysSchema.nullable(),
  paid: z.boolean(),
};

export const createLeaveTypeRequestSchema = z
  .object({ ...leaveTypeFields, paid: leaveTypeFields.paid.default(true) })
  .meta({ id: 'CreateLeaveTypeRequest' });

export type CreateLeaveTypeRequest = z.infer<typeof createLeaveTypeRequestSchema>;

export const updateLeaveTypeRequestSchema = z
  .object({
    name: leaveTypeFields.name.optional(),
    code: leaveTypeFields.code.optional(),
    yearlyDays: leaveTypeFields.yearlyDays.optional(),
    paid: leaveTypeFields.paid.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change')
  .meta({ id: 'UpdateLeaveTypeRequest' });

export type UpdateLeaveTypeRequest = z.infer<typeof updateLeaveTypeRequestSchema>;

export const leaveTypeIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Leave type id' }),
});

/* ---------- Leave requests ---------- */

export const leaveStatusSchema = z
  .enum(['pending', 'approved', 'rejected', 'cancelled'])
  .meta({ id: 'LeaveStatus' });
export type LeaveStatus = z.infer<typeof leaveStatusSchema>;

export const leaveSchema = z
  .object({
    id: z.uuid(),
    /** Membership id of the worker on leave. */
    workerId: z.uuid(),
    workerName: z.string(),
    employeeCode: z.string().nullable(),
    leaveTypeId: z.uuid(),
    leaveTypeName: z.string(),
    leaveTypeCode: z.string(),
    from: z.iso.date(),
    to: z.iso.date(),
    /** Half a day on `from` (then `to` equals `from`). */
    halfDay: z.boolean(),
    /** Days charged to the balance: working days in the range (weekly offs and holidays skipped). */
    days: leaveDaysSchema,
    reason: z.string(),
    status: leaveStatusSchema,
    requestedByName: z.string(),
    /** True when an admin or manager entered it for the worker (approved at once). */
    byStaff: z.boolean(),
    decidedByName: z.string().nullable(),
    decidedAt: z.iso.datetime().nullable(),
    /** The approver's note; always present on a rejection. */
    decisionNote: z.string().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Leave' });

export type Leave = z.infer<typeof leaveSchema>;

export const leaveListQuerySchema = z.object({
  status: leaveStatusSchema.optional(),
  /** One worker (membership id). Workers always get only their own. */
  workerId: z.uuid().optional(),
  /** Requests starting in this calendar year. */
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export const leaveListResponseSchema = z
  .object({ items: z.array(leaveSchema) })
  .meta({ id: 'LeaveList' });

export const createLeaveRequestSchema = z
  .object({
    leaveTypeId: z.uuid(),
    from: z.iso.date(),
    to: z.iso.date(),
    halfDay: z.boolean().default(false),
    reason: z.string().trim().min(3, 'Say briefly why').max(500),
    /** Staff only: record leave for this worker (approved at once). */
    workerId: z.uuid().optional(),
  })
  .refine((v) => v.to >= v.from, {
    message: 'The last day must not be before the first',
    path: ['to'],
  })
  .refine((v) => !v.halfDay || v.from === v.to, {
    message: 'A half day is a single day',
    path: ['halfDay'],
  })
  .refine((v) => v.from.slice(0, 4) === v.to.slice(0, 4), {
    message: 'Leave can’t cross into the next year; ask for two separate leaves',
    path: ['to'],
  })
  .meta({ id: 'CreateLeaveRequest' });

export type CreateLeaveRequest = z.infer<typeof createLeaveRequestSchema>;

export const leaveDecisionRequestSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    note: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.decision === 'approve' || (v.note && v.note.length >= 3), {
    message: 'Tell the worker why it is rejected',
    path: ['note'],
  })
  .meta({ id: 'LeaveDecisionRequest' });

export type LeaveDecisionRequest = z.infer<typeof leaveDecisionRequestSchema>;

export const leaveIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Leave id' }),
});

/* ---------- Balances ---------- */

export const leaveBalanceSchema = z
  .object({
    workerId: z.uuid(),
    workerName: z.string(),
    employeeCode: z.string().nullable(),
    leaveTypeId: z.uuid(),
    leaveTypeName: z.string(),
    leaveTypeCode: z.string(),
    /** Days given for the year (`null`: no limit). */
    quota: leaveDaysSchema.nullable(),
    /** True when an admin set this worker's quota instead of the type's default. */
    adjusted: z.boolean(),
    /** Approved leave starting this year. */
    used: leaveDaysSchema,
    /** Waiting for a decision; already held from what is available. */
    pending: leaveDaysSchema,
    /** quota − used − pending (`null`: no limit). Can go below 0 after a quota cut. */
    available: z.number().nullable(),
  })
  .meta({ id: 'LeaveBalance' });

export type LeaveBalance = z.infer<typeof leaveBalanceSchema>;

export const leaveBalanceQuerySchema = z.object({
  /** Calendar year; defaults to this year in the company's time zone. */
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  /** One worker (membership id). Workers always get only their own. */
  workerId: z.uuid().optional(),
});

export const leaveBalanceListResponseSchema = z
  .object({ year: z.number().int(), items: z.array(leaveBalanceSchema) })
  .meta({ id: 'LeaveBalanceList' });

export type LeaveBalanceListResponse = z.infer<typeof leaveBalanceListResponseSchema>;

export const setLeaveBalanceRequestSchema = z
  .object({
    workerId: z.uuid(),
    leaveTypeId: z.uuid(),
    year: z.number().int().min(2000).max(2100),
    /** The worker's quota for that year, e.g. with days carried over. */
    days: leaveDaysSchema,
  })
  .meta({ id: 'SetLeaveBalanceRequest' });

export type SetLeaveBalanceRequest = z.infer<typeof setLeaveBalanceRequestSchema>;
