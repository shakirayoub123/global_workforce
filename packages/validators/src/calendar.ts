import { z } from 'zod';

/* ---------- Shifts (plan §5: start/end time, grace minutes, weekly off) ---------- */

/** Local wall-clock time in the company's time zone, "HH:MM" (24 h). */
export const timeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time like 09:00')
  .meta({ id: 'TimeOfDay' });

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export const weekdaySchema = z.number().int().min(1).max(7);

export const WEEKDAY_LABEL: Record<number, string> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  7: 'Sun',
};

/** Minutes after midnight of an "HH:MM" time. */
export const minutesOfDay = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export const shiftSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    startTime: timeOfDaySchema,
    endTime: timeOfDaySchema,
    /** A first check-in up to this many minutes after `startTime` is not late. */
    graceMinutes: z.number().int(),
    /** Worked less than this (but something): the day is a half day. */
    halfDayMinutes: z.number().int(),
    /** Days with no work expected (ISO weekdays). */
    weeklyOff: z.array(weekdaySchema),
    /** Used for workers with no shift of their own. Exactly one per company. */
    isDefault: z.boolean(),
    /** Workers assigned to this shift. */
    workerCount: z.number().int(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Shift' });

export type Shift = z.infer<typeof shiftSchema>;

export const shiftListResponseSchema = z
  .object({ items: z.array(shiftSchema) })
  .meta({ id: 'ShiftList' });

export const shiftIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Shift id' }),
});

const shiftFields = {
  name: z.string().trim().min(2).max(60),
  startTime: timeOfDaySchema,
  endTime: timeOfDaySchema,
  graceMinutes: z.number().int().min(0).max(240),
  halfDayMinutes: z
    .number()
    .int()
    .min(0)
    .max(24 * 60),
  weeklyOff: z
    .array(weekdaySchema)
    .max(6, 'At least one working day is needed')
    .transform((days) => [...new Set(days)].sort()),
  isDefault: z.boolean(),
};

/** Same-day shifts only for now (D-134): end after start. */
const endAfterStart = (v: { startTime?: string; endTime?: string }) =>
  !v.startTime || !v.endTime || minutesOfDay(v.endTime) > minutesOfDay(v.startTime);
const endAfterStartIssue = {
  message: 'The shift must end after it starts, on the same day',
  path: ['endTime'],
};

export const createShiftRequestSchema = z
  .object({
    ...shiftFields,
    graceMinutes: shiftFields.graceMinutes.default(10),
    halfDayMinutes: shiftFields.halfDayMinutes.default(240),
    weeklyOff: shiftFields.weeklyOff.default([7]),
    isDefault: shiftFields.isDefault.default(false),
  })
  .refine(endAfterStart, endAfterStartIssue)
  .meta({ id: 'CreateShiftRequest' });

export type CreateShiftRequest = z.infer<typeof createShiftRequestSchema>;

/** Times are checked again against the stored shift in the API when only one is sent. */
export const updateShiftRequestSchema = z
  .object({
    name: shiftFields.name.optional(),
    startTime: shiftFields.startTime.optional(),
    endTime: shiftFields.endTime.optional(),
    graceMinutes: shiftFields.graceMinutes.optional(),
    halfDayMinutes: shiftFields.halfDayMinutes.optional(),
    weeklyOff: shiftFields.weeklyOff.optional(),
    /** Only `true` is meaningful: make this the default (the old default stops being one). */
    isDefault: z.literal(true).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change')
  .refine(endAfterStart, endAfterStartIssue)
  .meta({ id: 'UpdateShiftRequest' });

export type UpdateShiftRequest = z.infer<typeof updateShiftRequestSchema>;

/* ---------- Holidays (plan §6.4: company holiday calendar) ---------- */

export const holidaySchema = z
  .object({
    id: z.uuid(),
    date: z.iso.date(),
    name: z.string(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Holiday' });

export type Holiday = z.infer<typeof holidaySchema>;

export const holidayListResponseSchema = z
  .object({
    /** The year listed (the one asked for, or this year in the company's time zone). */
    year: z.number().int(),
    items: z.array(holidaySchema),
  })
  .meta({ id: 'HolidayList' });

export type HolidayListResponse = z.infer<typeof holidayListResponseSchema>;

export const holidayListQuerySchema = z.object({
  /** Calendar year; defaults to the current year in the company's time zone. */
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export const createHolidayRequestSchema = z
  .object({
    date: z.iso.date(),
    name: z.string().trim().min(2).max(80),
  })
  .meta({ id: 'CreateHolidayRequest' });

export type CreateHolidayRequest = z.infer<typeof createHolidayRequestSchema>;

export const holidayIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Holiday id' }),
});
