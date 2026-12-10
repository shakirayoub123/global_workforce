import { REGULARIZATION_WINDOW_DAYS } from '@workforce/validators';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { MyAttendance } from '@/components/attendance/my-attendance';
import {
  WORKER_COOKIE,
  getCurrentMembership,
  getMe,
  getServerApi,
  getServerWorkerApi,
} from '@/lib/api-server';

export const metadata: Metadata = { title: 'My attendance' };

/** The worker's last 30 days and their fix requests (plan §6.4 regularisation). */
export default async function MyAttendancePage() {
  const token = (await cookies()).get(WORKER_COOKIE)?.value;

  let companyId: string;
  let api: Awaited<ReturnType<typeof getServerApi>>;

  if (token) {
    api = await getServerWorkerApi();
    const { data: me } = await api.GET('/api/v1/me', { cache: 'no-store' });
    const worker = me?.memberships.find((m) => m.role === 'worker' && m.status === 'active');
    if (!me || !worker) redirect('/w/login');
    companyId = worker.companyId;
  } else {
    const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
    if (!me || !current) redirect('/w/login');
    if (current.role !== 'worker') redirect('/attendance/requests');
    companyId = current.companyId;
    api = await getServerApi();
  }

  const header = { 'x-company-id': companyId };
  // The API cuts the range at yesterday in the company's time zone.
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  now.setUTCDate(now.getUTCDate() - REGULARIZATION_WINDOW_DAYS);
  const from = now.toISOString().slice(0, 10);
  const [days, requests] = await Promise.all([
    api.GET('/api/v1/attendance/days', {
      params: { header, query: { from, to } },
      cache: 'no-store',
    }),
    api.GET('/api/v1/regularizations', { params: { header, query: {} }, cache: 'no-store' }),
  ]);
  if (!days.data) throw new Error(days.error?.message ?? 'Could not load attendance');

  return (
    <MyAttendance
      companyId={companyId}
      timezone={days.data.timezone}
      days={[...days.data.items].reverse()}
      requests={requests.data?.items ?? []}
    />
  );
}
