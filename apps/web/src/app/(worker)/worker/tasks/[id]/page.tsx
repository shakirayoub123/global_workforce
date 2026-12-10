import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { WorkerTask } from '@/components/tasks/worker-task';
import {
  WORKER_COOKIE,
  getCurrentMembership,
  getMe,
  getServerApi,
  getServerWorkerApi,
} from '@/lib/api-server';

export const metadata: Metadata = { title: 'Task' };

type Params = Promise<{ id: string }>;

/** One assigned task: update it and talk about it. */
export default async function WorkerTaskPage({ params }: { params: Params }) {
  const { id } = await params;
  const token = (await cookies()).get(WORKER_COOKIE)?.value;

  let companyId: string;
  let companyTimezone: string;
  let api: Awaited<ReturnType<typeof getServerApi>>;

  if (token) {
    api = await getServerWorkerApi();
    const { data: me } = await api.GET('/api/v1/me', { cache: 'no-store' });
    const worker = me?.memberships.find((m) => m.role === 'worker' && m.status === 'active');
    if (!me || !worker) redirect('/w/login');
    companyId = worker.companyId;
    companyTimezone = worker.companyTimezone;
  } else {
    const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
    if (!me || !current) redirect('/w/login');
    if (current.role !== 'worker') redirect(`/tasks/${id}`);
    companyId = current.companyId;
    companyTimezone = current.companyTimezone;
    api = await getServerApi();
  }

  const header = { 'x-company-id': companyId };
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
      companyId={companyId}
      timezone={companyTimezone}
      task={taskRes.data}
      comments={commentsRes.data?.items ?? []}
    />
  );
}
