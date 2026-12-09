import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { RequestsPanel } from '@/components/attendance/requests-panel';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Attendance fixes' };

/** Fix requests for admins and managers: approve, reject, or fix a day directly (plan §6.4). */
export default async function AttendanceRequestsPage() {
  const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
  if (!me || !current) redirect('/login');
  if (current.role === 'worker') redirect('/worker/attendance');

  const api = await getServerApi();
  const header = { 'x-company-id': current.companyId };
  const [requests, live, workersRes] = await Promise.all([
    api.GET('/api/v1/regularizations', { params: { header, query: {} }, cache: 'no-store' }),
    // Only for today's date and the company's time zone.
    api.GET('/api/v1/attendance/live', { params: { header, query: {} }, cache: 'no-store' }),
    api.GET('/api/v1/workers', { params: { header }, cache: 'no-store' }),
  ]);
  if (!requests.data) throw new Error(requests.error?.message ?? 'Could not load requests');
  if (!live.data) throw new Error(live.error?.message ?? 'Could not load attendance');

  const workers = (workersRes.data?.items ?? [])
    .filter((w) => w.status === 'active')
    .map((w) => ({ id: w.id, name: w.name, employeeCode: w.employeeCode }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/attendance"
          className="-ml-2 inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Live board
        </Link>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Attendance fixes</h1>
          <p className="text-sm text-muted-foreground">
            Workers ask here when they forgot to check in or out. An approved fix replaces the
            day&rsquo;s times; the original check-ins are kept.
          </p>
        </div>
      </div>
      <RequestsPanel
        companyId={current.companyId}
        timezone={live.data.timezone}
        today={live.data.today}
        requests={requests.data.items}
        workers={workers}
      />
    </div>
  );
}
