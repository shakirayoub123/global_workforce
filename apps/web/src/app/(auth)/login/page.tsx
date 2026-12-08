import { ArrowRight, HardHat } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/auth/login-form';
import { inviteTokenParam } from '@/lib/invite';

export const metadata: Metadata = { title: 'Sign in' };

/**
 * Admin / manager sign in. Workers sign in at `/w/login` (PIN-based). A link
 * with `?company=<code>` is a worker handover slip; bounce it to the worker page.
 */
export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const params = await searchParams;
  const inviteToken = inviteTokenParam(params.invite);
  if (inviteToken) return <LoginForm inviteToken={inviteToken} />;

  const company =
    typeof params.company === 'string' && /^[a-z0-9-]{1,60}$/i.test(params.company)
      ? params.company.toLowerCase()
      : undefined;
  if (company) redirect(`/w/login?company=${company}`);

  return (
    <div className="flex flex-col gap-6">
      <LoginForm />
      <Link
        href="/w/login"
        className="group flex items-center justify-between gap-3 rounded-xl border bg-muted/40 px-4 py-3 text-sm transition hover:bg-muted"
      >
        <span className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
            <HardHat className="size-4" />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="font-semibold text-foreground">Worker sign in</span>
            <span className="text-xs text-muted-foreground">
              Company code, employee code and PIN
            </span>
          </span>
        </span>
        <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </Link>
    </div>
  );
}
