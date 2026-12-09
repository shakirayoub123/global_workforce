import type { Metadata } from 'next';
import { SignupForm, type SignupInvite } from '@/components/auth/signup-form';
import { getServerApi } from '@/lib/api-server';
import { inviteTokenParam } from '@/lib/invite';

export const metadata: Metadata = { title: 'Create account' };

export default async function SignupPage({ searchParams }: PageProps<'/signup'>) {
  const token = inviteTokenParam((await searchParams).invite);
  let invite: SignupInvite | undefined;
  if (token) {
    // A broken or expired link just falls back to a normal sign-up; /invite explains why.
    const { data } = await (
      await getServerApi()
    ).GET('/api/v1/invitations/token/{token}', {
      params: { path: { token } },
      cache: 'no-store',
    });
    if (data) invite = { token, email: data.email, companyName: data.companyName };
  }
  return <SignupForm invite={invite} />;
}
