import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { WorkerTask } from '@/components/tasks/worker-task';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Task' };

type Params = Promise<{ id: string }>;

/** One assigned task: update it and talk about it. */
export default async function WorkerTaskPage({ params }: { params: Params }) {
  const [me, current, { id }] = await Promise.all([getMe(), getCurrentMembership(), params]);
  if (!me || !current) redirect('/login');
  if (current.role !== 'worker') redirect(`/tasks/${id}`);

  const api = await getServerApi();
  const header = { 'x-company-id': current.companyId };
  const [taskRes, commentsRes] = await Promise.all([
    api.GET('/api/v1/tasks/{id}', { params: { header, path: { id } }, cache: 'no-store' }),
    api.GET('/api/v1/tasks/{id}/comments', {
      params: { header, path: { id } },
      cache: 'no-store',
    }),
  ]);
  if (taskRes.response.status === 404 || !taskRes.data) notFound();

  return (
    <WorkerTask
      key={taskRes.data.id}
      companyId={current.companyId}
      timezone={current.companyTimezone}
      task={taskRes.data}
      comments={commentsRes.data?.items ?? []}
    />
  );
}
