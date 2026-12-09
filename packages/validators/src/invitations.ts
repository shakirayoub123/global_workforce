import { z } from 'zod';
import { membershipRoleSchema } from './me.ts';

/** Roles you can invite by email. Workers join with an employee code + PIN instead (S1.4). */
export const inviteRoleSchema = membershipRoleSchema.extract(['admin', 'manager']);

/** Invitation links carry 32 random bytes, base64url-encoded. */
export const invitationTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, 'Invalid invitation link');

export const INVITATION_TTL_DAYS = 7;

export const createInvitationRequestSchema = z
  .object({
    email: z.email().trim().toLowerCase().max(254),
    role: inviteRoleSchema,
  })
  .meta({ id: 'CreateInvitationRequest' });

/** A pending invitation, as admins see it on the Team page. */
export const invitationSchema = z
  .object({
    id: z.uuid(),
    email: z.string(),
    role: inviteRoleSchema,
    invitedByName: z.string(),
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    expired: z.boolean(),
  })
  .meta({ id: 'Invitation' });

export const createInvitationResponseSchema = z
  .object({
    invitation: invitationSchema,
    /** Shown once: the link is `/invite/{token}`. Only a hash is stored. */
    token: invitationTokenSchema,
  })
  .meta({ id: 'CreateInvitationResponse' });

export const invitationListResponseSchema = z
  .object({ items: z.array(invitationSchema) })
  .meta({ id: 'InvitationList' });

export const invitationIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Invitation id' }),
});

export const invitationTokenParamsSchema = z.object({
  token: invitationTokenSchema.meta({ param: { name: 'token', in: 'path' } }),
});

/** What the invite page shows before the person accepts. */
export const invitationPreviewSchema = z
  .object({
    companyName: z.string(),
    email: z.string(),
    role: inviteRoleSchema,
    invitedByName: z.string(),
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: 'InvitationPreview' });

export const acceptInvitationRequestSchema = z
  .object({ token: invitationTokenSchema })
  .meta({ id: 'AcceptInvitationRequest' });

export const acceptInvitationResponseSchema = z
  .object({ companyId: z.uuid(), role: inviteRoleSchema })
  .meta({ id: 'AcceptInvitationResponse' });

export type InviteRole = z.infer<typeof inviteRoleSchema>;
export type CreateInvitationRequest = z.infer<typeof createInvitationRequestSchema>;
export type Invitation = z.infer<typeof invitationSchema>;
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;
export type AcceptInvitationResponse = z.infer<typeof acceptInvitationResponseSchema>;
