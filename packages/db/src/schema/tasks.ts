import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { id, tenantPolicy, timestamps } from './_shared.ts';
import { companies } from './companies.ts';
import { memberships } from './memberships.ts';
import { projects } from './projects.ts';
import { users } from './users.ts';

export const taskStatus = pgEnum('task_status', ['todo', 'in_progress', 'blocked', 'done']);
export const taskPriority = pgEnum('task_priority', ['low', 'medium', 'high', 'urgent']);

/**
 * Work in a project (plan §5, §6.2). `parent_id` makes a subtask, to any depth; the
 * parent is fixed when the task is made. Progress of a task with subtasks is worked out
 * from them when read; `progress` here is what was last set on the task itself.
 */
export const tasks = pgTable(
  'tasks',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    parentId: uuid().references((): AnyPgColumn => tasks.id),
    title: text().notNull(),
    description: text(),
    status: taskStatus().notNull().default('todo'),
    priority: taskPriority().notNull().default('medium'),
    /** Local calendar date it is due. */
    dueDate: date(),
    progress: smallint().notNull().default(0),
    completedAt: timestamp({ withTimezone: true }),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    ...timestamps,
  },
  (t) => [
    check('tasks_progress_check', sql`${t.progress} between 0 and 100`),
    index('tasks_company_project_idx').on(t.companyId, t.projectId),
    index('tasks_company_parent_idx').on(t.companyId, t.parentId),
    tenantPolicy(t.companyId),
  ],
);

/** A note on a task from anyone who can see it (plan §5). Written once, never edited. */
export const taskComments = pgTable(
  'task_comments',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    taskId: uuid()
      .notNull()
      .references(() => tasks.id),
    authorId: uuid()
      .notNull()
      .references(() => users.id),
    body: text().notNull(),
    ...timestamps,
  },
  (t) => [
    index('task_comments_company_task_idx').on(t.companyId, t.taskId),
    tenantPolicy(t.companyId),
  ],
);

/** Who works on a task: one row per (task, membership). Removing someone soft-deletes it. */
export const taskAssignees = pgTable(
  'task_assignees',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    taskId: uuid()
      .notNull()
      .references(() => tasks.id),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    assignedBy: uuid()
      .notNull()
      .references(() => users.id),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('task_assignees_task_member_key')
      .on(t.taskId, t.membershipId)
      .where(sql`${t.deletedAt} is null`),
    index('task_assignees_company_member_idx').on(t.companyId, t.membershipId),
    tenantPolicy(t.companyId),
  ],
);
