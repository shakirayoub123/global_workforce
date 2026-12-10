import { invitationTokenSchema } from '@workforce/validators';

/** The `?invite=` search param, if it looks like an invitation token. */
export function inviteTokenParam(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' && invitationTokenSchema.safeParse(value).success
    ? value
    : undefined;
}

/** Full invitation link for the current site (client only). */
export function inviteLink(token: string): string {
  return `${window.location.origin}/invite/${token}`;
}
