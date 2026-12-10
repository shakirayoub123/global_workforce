import { z } from 'zod';

/** Kept in step with the `membership_role` / `membership_status` enums in @workforce/db. */
export const membershipRoleSchema = z
  .enum(['admin', 'manager', 'worker'])
  .meta({ id: 'MembershipRole' });
export const membershipStatusSchema = z
  .enum(['invited', 'active', 'disabled'])
  .meta({ id: 'MembershipStatus' });

export const meUserSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.email(),
    emailVerified: z.boolean(),
    image: z.string().nullable(),
  })
  .meta({ id: 'MeUser' });

export const meMembershipSchema = z
  .object({
    /** The membership id. Used anywhere the API wants a worker id (e.g. `POST /leaves`). */
    id: z.uuid(),
    companyId: z.uuid(),
    companyName: z.string(),
    companySlug: z.string(),
    /** IANA zone the company's dates and times are shown in, e.g. "Asia/Kolkata". */
    companyTimezone: z.string(),
    role: membershipRoleSchema,
    status: membershipStatusSchema,
    /** Workers only: the code they type at sign-in. Null for admins and managers. */
    employeeCode: z.string().nullable(),
  })
  .meta({ id: 'MeMembership' });

/** `GET /api/v1/me`: the bootstrap call web and mobile make after signing in. */
export const meResponseSchema = z
  .object({
    user: meUserSchema,
    /** Every company the user belongs to (a user can belong to several). */
    memberships: z.array(meMembershipSchema),
  })
  .meta({ id: 'MeResponse' });

export type MembershipRole = z.infer<typeof membershipRoleSchema>;
export type MembershipStatus = z.infer<typeof membershipStatusSchema>;
export type MeResponse = z.infer<typeof meResponseSchema>;
