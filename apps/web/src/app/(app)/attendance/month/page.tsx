import { DAY_STATUS_LABEL, type AttendanceDay, type DayStatus } from '@workforce/validators';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Attendance month' };

const CELL: Record<DayStatus, { short: string; className: string }> = {
  present: {
    short: 'P',
    className: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-400',
  },
  late: {
    short: 'L',
    className: 'bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-400',
  },
  half_day: {
    short: '½',
    className: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400',
  },
  absent: { short: 'A', className: 'bg-destructive/15 text-destructive' },
  weekly_off: { short: 'W', className: 'bg-muted text-muted-foreground' },
  holiday: {
    short: 'H',
    className: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-400',
  },
  leave: {
    short: 'Lv',
    className: 'bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-400',
  },
};

const monthLabel = (month: string) =>
  new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  );

function shiftMonth(month: string, by: number) {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}

const hours = (minutes: number) => (minutes / 60).toFixed(minutes % 60 ? 1 : 0);

function cellTitle(d: AttendanceDay, timezone: string) {
  const t = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat('en-IN', {
          hour: 'numeric',
          minute: '2-digit',
          timeZone: timezone,
        }).format(new Date(iso))
      : '—';
  const parts = [`${d.date}: ${DAY_STATUS_LABEL[d.status]}`];
  if (d.leaveTypeName) parts.push(`${d.leaveHalfDay ? 'half day of ' : ''}${d.leaveTypeName}`);
  if (d.firstIn)
    parts.push(`in ${t(d.firstIn)}, out ${t(d.lastOut)}`, `worked ${hours(d.workedMinutes)} h`);
  if (d.lateMinutes) parts.push(`${d.lateMinutes} min after start`);
  if (d.overtimeMinutes) parts.push(`${hours(d.overtimeMinutes)} h overtime`);
  if (d.missingCheckOut) parts.push('no check-out');
  return parts.join(' · ');
}

/** Month grid of attendance days for admins and managers (plan §6.3 `GET /attendance/days`). */
export default async function AttendanceMonthPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const [me, current, query] = await Promise.all([getMe(), getCurrentMembership(), searchParams]);
  if (!me || !current) redirect('/login');
  if (current.role === 'worker') redirect('/worker');

  const thisMonth = new Date().toISOString().slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month ?? '') ? query.month! : thisMonth;
  const from = `${month}-01`;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
  const to = last.toISOString().slice(0, 10);
  const dates = Array.from(
    { length: last.getUTCDate() },
    (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`,
  );

  const api = await getServerApi();
  const header = { 'x-company-id': current.companyId };
  const [daysRes, workersRes] = await Promise.all([
    api.GET('/api/v1/attendance/days', {
      params: { header, query: { from, to } },
      cache: 'no-store',
    }),
    api.GET('/api/v1/workers', { params: { header }, cache: 'no-store' }),
  ]);
  if (!daysRes.data) throw new Error(daysRes.error?.message ?? 'Could not load attendance');
  const { items, timezone, to: computedTo } = daysRes.data;
  const workers = (workersRes.data?.items ?? []).filter((w) => w.status === 'active');

  const byWorker = new Map<string, Map<string, AttendanceDay>>();
  for (const d of items) {
    const m = byWorker.get(d.workerId) ?? new Map<string, AttendanceDay>();
    m.set(d.date, d);
    byWorker.set(d.workerId, m);
  }

  const nav = (target: string, label: string, icon: React.ReactNode) => (
    <Link
      href={`/attendance/month?month=${target}`}
      aria-label={label}
      className={buttonVariants({ size: 'sm', variant: 'outline', className: 'size-8 p-0' })}
    >
      {icon}
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/attendance"
          className="-ml-2 inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Live board
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Attendance by month</h1>
            <p className="text-sm text-muted-foreground">
              Worked out from check-ins, each worker&rsquo;s shift and the holiday calendar. Days up
              to yesterday; hover a day for details.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {nav(shiftMonth(month, -1), 'Previous month', <ChevronLeft className="size-4" />)}
            <span className="w-36 text-center font-medium">{monthLabel(month)}</span>
            {nav(shiftMonth(month, 1), 'Next month', <ChevronRight className="size-4" />)}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          {(Object.keys(CELL) as DayStatus[]).map((s) => (
            <span key={s} className="flex items-center gap-1.5">
              <span
                className={cn(
                  'grid size-5 place-items-center rounded font-semibold',
                  CELL[s].className,
                )}
              >
                {CELL[s].short}
              </span>
              {DAY_STATUS_LABEL[s]}
            </span>
          ))}
        </div>
      </div>

      <Card className="py-0">
        <CardContent className="overflow-x-auto px-0">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b">
                <th className="sticky left-0 z-10 bg-card p-2 text-left text-sm font-medium">
                  Worker
                </th>
                {dates.map((d) => (
                  <th
                    key={d}
                    className="w-7 p-0.5 text-center font-normal text-muted-foreground tabular-nums"
                  >
                    {Number(d.slice(8))}
                  </th>
                ))}
                {['P', 'L', '½', 'A', 'OT h'].map((h) => (
                  <th key={h} className="px-2 text-right font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {workers.length === 0 && (
                <tr>
                  <td
                    colSpan={dates.length + 6}
                    className="p-8 text-center text-sm text-muted-foreground"
                  >
                    No workers yet.
                  </td>
                </tr>
              )}
              {workers.map((w) => {
                const days = byWorker.get(w.id);
                const list = [...(days?.values() ?? [])];
                const count = (s: DayStatus) => list.filter((d) => d.status === s).length;
                return (
                  <tr key={w.id} className="border-b last:border-0">
                    <td className="sticky left-0 z-10 bg-card p-2 whitespace-nowrap">
                      <Link href={`/workers/${w.id}`} className="font-medium hover:underline">
                        {w.name}
                      </Link>
                      <div className="font-mono text-muted-foreground">{w.employeeCode ?? '—'}</div>
                    </td>
                    {dates.map((date) => {
                      const d = days?.get(date);
                      return (
                        <td key={date} className="p-0.5 text-center">
                          {d ? (
                            <span
                              title={cellTitle(d, timezone)}
                              className={cn(
                                'mx-auto grid size-6 place-items-center rounded font-semibold',
                                CELL[d.status].className,
                                d.missingCheckOut && 'ring-1 ring-destructive',
                              )}
                            >
                              {CELL[d.status].short}
                            </span>
                          ) : (
                            <span className="text-muted-foreground/50">
                              {date > computedTo ? '' : '·'}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-2 text-right tabular-nums">{count('present')}</td>
                    <td className="px-2 text-right tabular-nums">{count('late')}</td>
                    <td className="px-2 text-right tabular-nums">{count('half_day')}</td>
                    <td className="px-2 text-right tabular-nums">{count('absent')}</td>
                    <td className="px-2 text-right tabular-nums">
                      {hours(list.reduce((sum, d) => sum + d.overtimeMinutes, 0))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
