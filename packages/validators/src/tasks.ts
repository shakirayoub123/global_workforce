import { z } from 'zod';

/* ---------- Tasks (plan §6.2: subtasks, assignees, due dates, progress roll-up) ---------- */

/** Kept in step with the `task_status` enum in @workforce/db. */
export const taskStatusSchema = z
  .enum(['todo', 'in_progress', 'blocked', 'done'])
  .meta({ id: 'TaskStatus' });
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  blocked: 'Blocked',
  done: 'Done',
};

/** Kept in step with the `task_priority` enum in @workforce/db. */
export const taskPrioritySchema = z
  .enum(['low', 'medium', 'high', 'urgent'])
  .meta({ id: 'TaskPriority' });
export type TaskPriority = z.infer<typeof taskPrioritySchema>;

export const TASK_PRIORITY_LABEL: Record<TaskPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const progressSchema = z.number().int().min(0).max(100);

export const taskAssigneeSchema = z
  .object({
    /** Membership id. */
    id: z.uuid(),
    name: z.string(),
    employeeCode: z.string().nullable(),
  })
  .meta({ id: 'TaskAssignee' });

export type TaskAssignee = z.infer<typeof taskAssigneeSchema>;

export const taskSchema = z
  .object({
    id: z.uuid(),
    projectId: z.uuid(),
    projectName: z.string(),
    /** The task this is a subtask of; null for a top-level task. */
    parentId: z.uuid().nullable(),
    title: z.string(),
    description: z.string().nullable(),
    status: taskStatusSchema,
    priority: taskPrioritySchema,
    /** Local calendar date it is due. */
    dueDate: z.iso.date().nullable(),
    /** Past its due date (in the company's time zone) and not done. */
    overdue: z.boolean(),
    /**
     * 0–100. A done task is 100. A task with subtasks: the average of its subtasks
     * (set on the subtasks, not here); otherwise as last set.
     */
    progress: progressSchema,
    /** Live direct subtasks, and how many of them are done. */
    subtaskCount: z.number().int(),
    subtasksDone: z.number().int(),
    assignees: z.array(taskAssigneeSchema),
    completedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Task' });

export type Task = z.infer<typeof taskSchema>;

export const taskListQuerySchema = z.object({
  projectId: z.uuid().optional(),
  /** Only tasks assigned to me. Workers always get only their own. */
  mine: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  /** One assignee (membership id). */
  assigneeId: z.uuid().optional(),
  status: taskStatusSchema.optional(),
});

export const taskListResponseSchema = z
  .object({ items: z.array(taskSchema) })
  .meta({ id: 'TaskList' });

export const taskDetailSchema = taskSchema
  .extend({
    /** Direct subtasks, in creation order. */
    subtasks: z.array(taskSchema),
  })
  .meta({ id: 'TaskDetail' });

export type TaskDetail = z.infer<typeof taskDetailSchema>;

export const taskIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Task id' }),
});

const taskFields = {
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(5_000),
  priority: taskPrioritySchema,
  dueDate: z.iso.date(),
  /** Membership ids; replaces the whole list on update. */
  assigneeIds: z.array(z.uuid()).max(50),
};

export const createTaskRequestSchema = z
  .object({
    projectId: z.uuid(),
    /** Make it a subtask of this task (same project). */
    parentId: z.uuid().optional(),
    title: taskFields.title,
    description: taskFields.description.optional(),
    priority: taskFields.priority.default('medium'),
    dueDate: taskFields.dueDate.optional(),
    assigneeIds: taskFields.assigneeIds.default([]),
  })
  .meta({ id: 'CreateTaskRequest' });

export type CreateTaskRequest = z.infer<typeof createTaskRequestSchema>;

/** Workers may send only `status` and `progress`, on tasks assigned to them. */
export const updateTaskRequestSchema = z
  .object({
    title: taskFields.title.optional(),
    description: taskFields.description.nullable().optional(),
    status: taskStatusSchema.optional(),
    priority: taskFields.priority.optional(),
    dueDate: taskFields.dueDate.nullable().optional(),
    progress: progressSchema.optional(),
    assigneeIds: taskFields.assigneeIds.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change')
  .meta({ id: 'UpdateTaskRequest' });

export type UpdateTaskRequest = z.infer<typeof updateTaskRequestSchema>;

/* ---------- Comments (plan §6.2: POST /tasks/:id/comments) ---------- */

export const taskCommentSchema = z
  .object({
    id: z.uuid(),
    taskId: z.uuid(),
    authorName: z.string(),
    /** Written by the person asking. */
    mine: z.boolean(),
    body: z.string(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'TaskComment' });

export type TaskComment = z.infer<typeof taskCommentSchema>;

export const taskCommentListResponseSchema = z
  .object({ items: z.array(taskCommentSchema) })
  .meta({ id: 'TaskCommentList' });

export const createTaskCommentRequestSchema = z
  .object({ body: z.string().trim().min(1, 'Write something').max(2_000) })
  .meta({ id: 'CreateTaskCommentRequest' });

export type CreateTaskCommentRequest = z.infer<typeof createTaskCommentRequestSchema>;
