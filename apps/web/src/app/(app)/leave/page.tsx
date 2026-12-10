import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LeavePanel } from '@/components/leave/leave-panel';
import { buttonVariants } from '@/components/ui/button';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Leave' };

/** Leave for admins and managers: approvals, recording leave, balances (plan §6.4). */
export default async function LeavePage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const [me, current, query] = await Promise.all([getMe(), getCurrentMembership(), searchParams]);
  if (!me || !current) redirect('/login');
  if (current.role === 'worker') redirect('/worker/leave');

  const asked = /^\d{4}$/.test(query.year ?? '') ? Number(query.year) : undefined;
  const api = await getServerApi();
  const header = { 'x-company-id': current.companyId };
  const [balances, leaves, pending, types, workersRes] = await Promise.all([
    api.GET('/api/v1/leave-balances', {
      params: { header, query: asked ? { year: asked } : {} },
      cache: 'no-store',
    }),
    api.GET('/api/v1/leaves', {
      params: { header, query: asked ? { year: asked } : {} },
      cache: 'no-store',
    }),
    // Waiting requests show whatever year is open.
    api.GET('/api/v1/leaves', {
      params: { header, query: { status: 'pending' } },
      cache: 'no-store',
    }),
    api.GET('/api/v1/leave-types', { params: { header }, cache: 'no-store' }),
    api.GET('/api/v1/workers', { params: { header }, cache: 'no-store' }),
  ]);
  if (!balances.data) throw new Error(balances.error?.message ?? 'Could not load balances');
  if (!leaves.data) throw new Error(leaves.error?.message ?? 'Could not load leave');
  const year = balances.data.year;

  const workers = (workersRes.data?.items ?? [])
    .filter((w) => w.status === 'active')
    .map((w) => ({ id: w.id, name: w.name, employeeCode: w.employeeCode }));

  const yearLink = (y: number) => (
    <Link
      href={`/leave?year=${y}`}
      aria-label={`Leave in ${y}`}
      className={buttonVariants({ size: 'sm', variant: 'outline', className: 'size-8 p-0' })}
    >
      {y < year ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Leave</h1>
          <p className="text-sm text-muted-foreground">
            Approve requests, record leave for a worker, and see what each worker has left.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {yearLink(year - 1)}
          <span className="w-12 text-center font-medium tabular-nums">{year}</span>
          {yearLink(year + 1)}
        </div>
      </div>
      <LeavePanel
        companyId={current.companyId}
        year={year}
        canSetQuota={current.role === 'admin'}
        pending={pending.data?.items ?? []}
        decided={leaves.data.items.filter((l) => l.status !== 'pending')}
        balances={balances.data.items}
        types={types.data?.items ?? []}
        workers={workers}
      />
    </div>
  );
}
