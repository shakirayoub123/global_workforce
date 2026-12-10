import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { MyLeave } from '@/components/leave/my-leave';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'My leave' };

/** The worker's balances, their requests and a form to ask for leave (plan §6.4). */
export default async function MyLeavePage() {
  const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
  if (!me || !current) redirect('/login');
  if (current.role !== 'worker') redirect('/leave');

  const api = await getServerApi();
  const header = { 'x-company-id': current.companyId };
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
      companyId={current.companyId}
      today={mine.data?.today ?? new Date().toISOString().slice(0, 10)}
      year={balances.data.year}
      balances={balances.data.items}
      leaves={leaves.data?.items ?? []}
      types={types.data?.items ?? []}
    />
  );
}
