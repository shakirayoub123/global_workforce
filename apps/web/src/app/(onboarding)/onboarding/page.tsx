import { ArrowLeft, Building2 } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CreateCompanyForm } from '@/components/onboarding/create-company-form';
import { ThemeToggle } from '@/components/theme-toggle';
import { getCurrentMembership, getMe } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Set up your company' };

/**
 * Company setup. Signed-in users without a company are sent here by the (app) layout;
 * it sits outside (app) so that redirect can't loop. Also used to create another company.
 */
export default async function OnboardingPage() {
  const me = await getMe();
  if (!me) redirect('/login');
  // No active company yet (new user, or disabled everywhere): no way back to the dashboard.
  const firstCompany = !(await getCurrentMembership());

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
      <div className="flex flex-1 flex-col items-center justify-center gap-4">
        <div className="w-full max-w-md text-center">
          <h1 className="text-2xl font-semibold tracking-tight">
            Welcome, {me.user.name.split(' ')[0]}
          </h1>
          <p className="text-sm text-muted-foreground">
            One quick step and your dashboard is ready.
          </p>
        </div>
        <div className="w-full max-w-md">
          <CreateCompanyForm firstCompany={firstCompany} />
        </div>
        {!firstCompany && (
          <Link
            href="/dashboard"
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" /> Back to dashboard
          </Link>
        )}
      </div>
    </main>
  );
}
