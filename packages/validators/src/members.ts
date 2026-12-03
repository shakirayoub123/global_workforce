import { z } from 'zod';
import { membershipRoleSchema, membershipStatusSchema } from './me.ts';

/** A person's membership in the current company, as the Team page shows it. */
export const memberSchema = z
  .object({
    id: z.uuid().meta({ description: 'Membership id' }),
    userId: z.uuid(),
    name: z.string(),
    email: z.string(),
    role: membershipRoleSchema,
    status: membershipStatusSchema,
    employeeCode: z.string().nullable(),
    /** Workers only: locked after too many wrong PINs, until an admin sets a new one. */
    pinLocked: z.boolean(),
    joinedAt: z.iso.datetime(),
  })
  .meta({ id: 'Member' });

export const memberListResponseSchema = z
  .object({ items: z.array(memberSchema) })
  .meta({ id: 'MemberList' });

export const memberIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Membership id' }),
});

/** Admins change a member's role, or disable / re-enable them. "invited" is set only by invitations. */
export const updateMemberRequestSchema = z
  .object({
    role: membershipRoleSchema.optional(),
    status: z.enum(['active', 'disabled']).optional(),
  })
  .refine((v) => v.role !== undefined || v.status !== undefined, 'Nothing to change')
  .meta({ id: 'UpdateMemberRequest' });

export type Member = z.infer<typeof memberSchema>;
export type UpdateMemberRequest = z.infer<typeof updateMemberRequestSchema>;
