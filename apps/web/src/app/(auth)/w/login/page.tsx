import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { WorkerLoginForm } from '@/components/auth/worker-login-form';

export const metadata: Metadata = { title: 'Worker sign in' };

/**
 * Worker PIN sign-in at `/w/login`. A direct shortcut from the admin handover
 * slip opens here with the company code filled in.
 */
export default async function WorkerLoginPage({ searchParams }: PageProps<'/w/login'>) {
  const params = await searchParams;
  const company =
    typeof params.company === 'string' && /^[a-z0-9-]{1,60}$/i.test(params.company)
      ? params.company.toLowerCase()
      : undefined;

  return (
    <div className="flex flex-col gap-6">
      <WorkerLoginForm companyCode={company} />
      <Link
        href="/login"
        className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Admin or manager sign in
      </Link>
    </div>
  );
}
