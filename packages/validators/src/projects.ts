import { z } from 'zod';

/** Kept in step with the `project_type` enum in @workforce/db. */
export const projectTypeSchema = z.enum(['regular', 'gps']).meta({ id: 'ProjectType' });
export type ProjectType = z.infer<typeof projectTypeSchema>;

/** Kept in step with the `project_status` enum in @workforce/db. */
export const projectStatusSchema = z
  .enum(['planned', 'active', 'on_hold', 'completed', 'cancelled'])
  .meta({ id: 'ProjectStatus' });
export type ProjectStatus = z.infer<typeof projectStatusSchema>;

/** The humane labels for every status, so API, web and mobile agree. */
export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  planned: 'Planned',
  active: 'Active',
  on_hold: 'On hold',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a 6-digit hex colour like #63A112');

/** One row on the Projects page (plan §6.2). */
export const projectSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    code: z.string().nullable(),
    description: z.string().nullable(),
    color: z.string().nullable(),
    type: projectTypeSchema,
    status: projectStatusSchema,
    startDate: z.iso.date().nullable(),
    endDate: z.iso.date().nullable(),
    /** 0–100, the average of its top-level tasks (which roll up their subtasks); null without tasks. */
    progress: z.number().int().min(0).max(100).nullable(),
    /** Live top-level tasks, and how many are done. */
    taskCount: z.number().int(),
    tasksDone: z.number().int(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Project' });

export type Project = z.infer<typeof projectSchema>;

export const projectListResponseSchema = z
  .object({ items: z.array(projectSchema) })
  .meta({ id: 'ProjectList' });

export const projectIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Project id' }),
});

const projectCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{0,19}$/, 'Use 1–20 letters, digits or dashes');

export const createProjectRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    /** Optional short code, unique within the company; admins hand it out. */
    code: projectCodeSchema.optional(),
    description: z.string().trim().max(2_000).optional(),
    color: hexColor.optional(),
    type: projectTypeSchema.default('regular'),
    status: projectStatusSchema.default('active'),
    startDate: z.iso.date().optional(),
    endDate: z.iso.date().optional(),
  })
  .refine((v) => !v.startDate || !v.endDate || v.startDate <= v.endDate, {
    message: 'End date cannot be before start date',
    path: ['endDate'],
  })
  .meta({ id: 'CreateProjectRequest' });

export type CreateProjectRequest = z.infer<typeof createProjectRequestSchema>;

export const updateProjectRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    code: projectCodeSchema.nullable().optional(),
    description: z.string().trim().max(2_000).nullable().optional(),
    color: hexColor.nullable().optional(),
    type: projectTypeSchema.optional(),
    status: projectStatusSchema.optional(),
    startDate: z.iso.date().nullable().optional(),
    endDate: z.iso.date().nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change')
  .refine((v) => !v.startDate || !v.endDate || v.startDate <= v.endDate, {
    message: 'End date cannot be before start date',
    path: ['endDate'],
  })
  .meta({ id: 'UpdateProjectRequest' });

export type UpdateProjectRequest = z.infer<typeof updateProjectRequestSchema>;
