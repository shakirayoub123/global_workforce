import type { MyAttendanceResponse } from '@workforce/validators';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { WorkerHome } from '@/components/app/worker-home';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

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

  const api = await getServerApi();
  const { data } = await api.GET('/api/v1/attendance/me', {
    params: { header: { 'x-company-id': current.companyId } },
    cache: 'no-store',
  });
  // The generated client widens `[lng, lat]` tuples to number[] (D-099); the API validated them.
  const attendance = (data ?? null) as MyAttendanceResponse | null;

  const firstName = me.user.name.split(' ')[0];
  return (
    <WorkerHome
      firstName={firstName ?? me.user.name}
      companyName={current.companyName}
      companyId={current.companyId}
      userId={me.user.id}
      employeeCode={current.employeeCode ?? null}
      today={today()}
      attendance={attendance}
      workedMinutesToday={attendance?.workedMinutes ?? 0}
    />
  );
}
