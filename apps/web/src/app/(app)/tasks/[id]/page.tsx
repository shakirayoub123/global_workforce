import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { TaskComments } from '@/components/tasks/task-comments';
import { TaskEditor } from '@/components/tasks/task-editor';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Task' };

type Params = Promise<{ id: string }>;

/** One task: edit it, assign people, break it into subtasks. Admins and managers. */
export default async function TaskPage({ params }: { params: Params }) {
  const [me, current, { id }] = await Promise.all([getMe(), getCurrentMembership(), params]);
  if (!me || !current) redirect('/login');
  if (current.role === 'worker') redirect(`/worker/tasks/${id}`);

  const api = await getServerApi();
  const header = { 'x-company-id': current.companyId };
  const [taskRes, membersRes, commentsRes] = await Promise.all([
    api.GET('/api/v1/tasks/{id}', { params: { header, path: { id } }, cache: 'no-store' }),
    api.GET('/api/v1/members', { params: { header }, cache: 'no-store' }),
    api.GET('/api/v1/tasks/{id}/comments', {
      params: { header, path: { id } },
      cache: 'no-store',
    }),
  ]);
  if (taskRes.response.status === 404 || !taskRes.data) notFound();
  const task = taskRes.data;

  // The parent, for the way back up the tree.
  const parent = task.parentId
    ? (
        await api.GET('/api/v1/tasks/{id}', {
          params: { header, path: { id: task.parentId } },
          cache: 'no-store',
        })
      ).data
    : null;

  const people = (membersRes.data?.items ?? [])
    .filter((m) => m.status === 'active')
    .map((m) => ({ id: m.id, name: m.name, role: m.role, employeeCode: m.employeeCode }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <Link
          href={`/projects/${task.projectId}/tasks`}
          className="-ml-2 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> {task.projectName} tasks
        </Link>
        {parent && (
          <Link
            href={`/tasks/${parent.id}`}
            className="text-muted-foreground hover:text-foreground hover:underline"
          >
            ↑ Part of: {parent.title}
          </Link>
        )}
      </div>
      <TaskEditor key={task.id} companyId={current.companyId} task={task} people={people} />
      <Card className="lg:mr-[21.5rem]">
        <CardHeader>
          <CardTitle>Comments</CardTitle>
        </CardHeader>
        <CardContent>
          <TaskComments
            companyId={current.companyId}
            taskId={task.id}
            comments={commentsRes.data?.items ?? []}
            timezone={current.companyTimezone}
          />
        </CardContent>
      </Card>
    </div>
  );
}
