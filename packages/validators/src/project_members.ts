import { z } from 'zod';
import { membershipRoleSchema } from './me.ts';

/**
 * A person assigned to a project (plan §6.2). The `id` is the assignment id;
 * `membershipId` is the person's membership id (same as on Member/Worker).
 */
export const projectMemberSchema = z
  .object({
    id: z.uuid(),
    membershipId: z.uuid(),
    name: z.string(),
    role: membershipRoleSchema,
    employeeCode: z.string().nullable(),
    assignedAt: z.iso.datetime(),
  })
  .meta({ id: 'ProjectMember' });

export type ProjectMember = z.infer<typeof projectMemberSchema>;

export const projectMemberListResponseSchema = z
  .object({ items: z.array(projectMemberSchema) })
  .meta({ id: 'ProjectMemberList' });

export const projectMemberIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Project id' }),
  membershipId: z
    .uuid()
    .meta({ param: { name: 'membershipId', in: 'path' }, description: 'Membership id' }),
});

export const addProjectMemberRequestSchema = z
  .object({ membershipId: z.uuid() })
  .meta({ id: 'AddProjectMemberRequest' });

export type AddProjectMemberRequest = z.infer<typeof addProjectMemberRequestSchema>;
