import { REGULARIZATION_WINDOW_DAYS } from '@workforce/validators';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { MyAttendance } from '@/components/attendance/my-attendance';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'My attendance' };

/** The worker's last 30 days and their fix requests (plan §6.4 regularisation). */
export default async function MyAttendancePage() {
  const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
  if (!me || !current) redirect('/login');
  if (current.role !== 'worker') redirect('/attendance/requests');

  const api = await getServerApi();
  const header = { 'x-company-id': current.companyId };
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
      companyId={current.companyId}
      timezone={days.data.timezone}
      days={[...days.data.items].reverse()}
      requests={requests.data?.items ?? []}
    />
  );
}
