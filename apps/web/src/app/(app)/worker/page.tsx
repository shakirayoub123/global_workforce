import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { WorkerHome } from '@/components/app/worker-home';
import { getCurrentMembership, getMe } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Worker' };

function today(): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());
}

/** The worker PWA home at `/worker`. Staff hitting this bounce to `/dashboard`. */
export default async function WorkerPage() {
  const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
  if (!me || !current) redirect('/login');
  if (current.role !== 'worker') redirect('/dashboard');

  const firstName = me.user.name.split(' ')[0];
  return (
    <WorkerHome
      firstName={firstName ?? me.user.name}
      companyName={current.companyName}
      employeeCode={current.employeeCode ?? null}
      today={today()}
    />
  );
}
