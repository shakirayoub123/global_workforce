import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AdminDashboard } from '@/components/app/admin-dashboard';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Dashboard' };

/** Today's date in the company's time zone. */
function today(): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());
}

export default async function DashboardPage() {
  const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
  if (!me || !current) redirect('/login');
  // Workers have their own home at /worker (plan §8).
  if (current.role === 'worker') redirect('/worker');

  const api = await getServerApi();
  const header = { 'x-company-id': current.companyId };
  const canSeeLive = current.role === 'admin' || current.role === 'manager';

  // Pull everything in parallel so the page is one round-trip. A failing fetch
  // falls back to zero — the dashboard shouldn't error out just because one
  // module is quiet.
  const [projectsRes, workersRes, membersRes, liveRes] = await Promise.all([
    api.GET('/api/v1/projects', { params: { header }, cache: 'no-store' }),
    api.GET('/api/v1/workers', { params: { header }, cache: 'no-store' }),
    api.GET('/api/v1/members', { params: { header }, cache: 'no-store' }),
    canSeeLive
      ? api.GET('/api/v1/attendance/live', { params: { header }, cache: 'no-store' })
      : Promise.resolve({ data: null }),
  ]);

  const projects = projectsRes.data?.items ?? [];
  const workers = workersRes.data?.items ?? [];
  const members = membersRes.data?.items ?? [];
  const live = liveRes.data ?? null;

  const firstName = me.user.name.split(' ')[0] ?? me.user.name;

  return (
    <AdminDashboard
      firstName={firstName}
      today={today()}
      role={current.role}
      companyName={current.companyName}
      companies={me.memberships}
      workersByMonth={groupWorkersByMonth(workers)}
      stats={{
        projectsTotal: projects.length,
        projectsActive: projects.filter((p) => p.status === 'active').length,
        workersTotal: workers.length,
        workersActive: workers.filter((w) => w.status === 'active').length,
        teamTotal: members.length,
        presentNow: live?.counts.in ?? null,
        outToday: live?.counts.out ?? null,
        notIn: live?.counts.notIn ?? null,
        needsReview: live?.counts.needsReview ?? null,
      }}
    />
  );
}

/** Count worker joins per month for the last 12 months, in the order Jan→Dec slide. */
function groupWorkersByMonth(workers: { joinedAt: string }[]): { label: string; count: number }[] {
  const now = new Date();
  const MONTHS = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const buckets: { key: string; label: string; count: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    buckets.push({
      key: `${d.getFullYear()}-${d.getMonth()}`,
      label: MONTHS[d.getMonth()]!,
      count: 0,
    });
  }
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  for (const w of workers) {
    const d = new Date(w.joinedAt);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    const bucket = byKey.get(key);
    if (bucket) bucket.count += 1;
  }
  return buckets.map(({ label, count }) => ({ label, count }));
}
