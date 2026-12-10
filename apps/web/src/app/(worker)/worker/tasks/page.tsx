import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { MyTasks } from '@/components/tasks/my-tasks';
import {
  WORKER_COOKIE,
  getCurrentMembership,
  getMe,
  getServerApi,
  getServerWorkerApi,
} from '@/lib/api-server';

export const metadata: Metadata = { title: 'My tasks' };

/** The worker's assigned tasks (plan §8: "today's tasks"). */
export default async function MyTasksPage() {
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
    if (current.role !== 'worker') redirect('/dashboard');
    companyId = current.companyId;
    api = await getServerApi();
  }

  const { data, error } = await api.GET('/api/v1/tasks', {
    params: { header: { 'x-company-id': companyId }, query: {} },
    cache: 'no-store',
  });
  if (!data) throw new Error(error?.message ?? 'Could not load tasks');

  return <MyTasks tasks={data.items} />;
}
