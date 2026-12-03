import { Building2, MailX } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AcceptInvite, SwitchAccount } from '@/components/invite/accept-invite';
import { ThemeToggle } from '@/components/theme-toggle';
import { buttonVariants } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { getMe, getServerApi } from '@/lib/api-server';
import { inviteTokenParam } from '@/lib/invite';

export const metadata: Metadata = { title: 'Invitation' };

const ROLE_LABEL = { admin: 'an admin', manager: 'a manager' } as const;

/**
 * Where an invitation link lands. Works signed out (offers sign-in / sign-up with the
 * invited email) and signed in (accept, or switch account if the email doesn't match).
 */
export default async function InvitePage({ params }: PageProps<'/invite/[token]'>) {
  const token = inviteTokenParam((await params).token);
  if (!token) return <Unusable message="This invitation link isn't valid." />;

  const api = await getServerApi();
  const [{ data: invite, error }, me] = await Promise.all([
    api.GET('/api/v1/invitations/token/{token}', {
      params: { path: { token } },
      cache: 'no-store',
    }),
    getMe().catch(() => null),
  ]);
  if (!invite) {
    return (
      <Unusable message={error?.message ?? 'Could not load this invitation.'} signedIn={!!me} />
    );
  }

  const signedInAs = me?.user.email.toLowerCase();
  return (
    <Shell>
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Join {invite.companyName}</CardTitle>
          <CardDescription>
            {invite.invitedByName} invited <strong>{invite.email}</strong> to join as{' '}
            {ROLE_LABEL[invite.role]}.
          </CardDescription>
        </CardHeader>
        {!me ? (
          <CardFooter className="flex flex-col gap-3">
            <Link
              href={`/signup?invite=${token}`}
              className={buttonVariants({ className: 'w-full' })}
            >
              Create an account
            </Link>
            <Link
              href={`/login?invite=${token}`}
              className={buttonVariants({ variant: 'outline', className: 'w-full' })}
            >
              I already have an account
            </Link>
          </CardFooter>
        ) : signedInAs === invite.email ? (
          <CardFooter>
            <AcceptInvite token={token} />
          </CardFooter>
        ) : (
          <>
            <CardContent className="text-sm text-muted-foreground">
              You&apos;re signed in as <strong className="text-foreground">{me.user.email}</strong>.
              Sign in as {invite.email} to accept.
            </CardContent>
            <CardFooter>
              <SwitchAccount token={token} />
            </CardFooter>
          </>
        )}
      </Card>
    </Shell>
  );
}

function Unusable({ message, signedIn = false }: { message: string; signedIn?: boolean }) {
  return (
    <Shell>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MailX className="size-5 text-muted-foreground" /> Invitation unavailable
          </CardTitle>
          <CardDescription>{message}</CardDescription>
        </CardHeader>
        <CardFooter>
          <Link
            href={signedIn ? '/dashboard' : '/login'}
            className={buttonVariants({ variant: 'outline', className: 'w-full' })}
          >
            {signedIn ? 'Go to dashboard' : 'Sign in'}
          </Link>
        </CardFooter>
      </Card>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-svh flex-col gap-6 bg-muted/40 p-6 md:p-10">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-semibold">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Building2 className="size-5" />
          </div>
          Workforce
        </div>
        <ThemeToggle />
      </div>
      <div className="flex flex-1 items-center justify-center">
        <div className="w-full max-w-md">{children}</div>
      </div>
    </main>
  );
}
