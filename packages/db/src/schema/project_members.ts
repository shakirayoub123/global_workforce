import { index, pgTable, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { id, tenantPolicy, timestamps } from './_shared.ts';
import { companies } from './companies.ts';
import { memberships } from './memberships.ts';
import { projects } from './projects.ts';
import { users } from './users.ts';

/**
 * A worker, manager or admin assigned to a project (plan §6.2). One row per
 * (project, membership). Deleting a membership keeps the assignment row, but
 * the FK prevents orphan rows against a dropped membership.
 */
export const projectMembers = pgTable(
  'project_members',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    assignedBy: uuid()
      .notNull()
      .references(() => users.id),
    assignedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    unique('project_members_project_member_key').on(t.projectId, t.membershipId),
    index('project_members_company_project_idx').on(t.companyId, t.projectId),
    index('project_members_member_idx').on(t.membershipId),
    tenantPolicy(t.companyId),
  ],
);
