import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { MyLeave } from '@/components/leave/my-leave';
import {
  WORKER_COOKIE,
  getCurrentMembership,
  getMe,
  getServerApi,
  getServerWorkerApi,
} from '@/lib/api-server';

export const metadata: Metadata = { title: 'My leave' };

/** The worker's balances, their requests and a form to ask for leave (plan §6.4). */
export default async function MyLeavePage() {
  const token = (await cookies()).get(WORKER_COOKIE)?.value;

  let companyId: string;
  let workerMembershipId: string;
  let api: Awaited<ReturnType<typeof getServerApi>>;

  if (token) {
    api = await getServerWorkerApi();
    const { data: me } = await api.GET('/api/v1/me', { cache: 'no-store' });
    const worker = me?.memberships.find((m) => m.role === 'worker' && m.status === 'active');
    if (!me || !worker) redirect('/w/login');
    companyId = worker.companyId;
    workerMembershipId = worker.id;
  } else {
    const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
    if (!me || !current) redirect('/w/login');
    if (current.role !== 'worker') redirect('/leave');
    companyId = current.companyId;
    workerMembershipId = current.id;
    api = await getServerApi();
  }

  const header = { 'x-company-id': companyId };
  const [balances, leaves, types, mine] = await Promise.all([
    api.GET('/api/v1/leave-balances', { params: { header, query: {} }, cache: 'no-store' }),
    api.GET('/api/v1/leaves', { params: { header, query: {} }, cache: 'no-store' }),
    api.GET('/api/v1/leave-types', { params: { header }, cache: 'no-store' }),
    // Only for today's date in the company's time zone.
    api.GET('/api/v1/attendance/me', { params: { header }, cache: 'no-store' }),
  ]);
  if (!balances.data) throw new Error(balances.error?.message ?? 'Could not load leave');

  return (
    <MyLeave
      companyId={companyId}
      workerMembershipId={workerMembershipId}
      today={mine.data?.today ?? new Date().toISOString().slice(0, 10)}
      year={balances.data.year}
      balances={balances.data.items}
      leaves={leaves.data?.items ?? []}
      types={types.data?.items ?? []}
    />
  );
}
