import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { MyTasks } from '@/components/tasks/my-tasks';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'My tasks' };

/** The worker's assigned tasks (plan §8: "today's tasks"). */
export default async function MyTasksPage() {
  const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
  if (!me || !current) redirect('/login');
  if (current.role !== 'worker') redirect('/dashboard');

  const api = await getServerApi();
  const { data, error } = await api.GET('/api/v1/tasks', {
    params: { header: { 'x-company-id': current.companyId }, query: {} },
    cache: 'no-store',
  });
  if (!data) throw new Error(error?.message ?? 'Could not load tasks');

  return <MyTasks tasks={data.items} />;
}
