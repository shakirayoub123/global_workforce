import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ProjectTasks } from '@/components/tasks/project-tasks';
import { ProgressBar } from '@/components/tasks/task-bits';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Project tasks' };

type Params = Promise<{ id: string }>;

/** A project's tasks as a tree or a board (plan §6.2). Admins and managers. */
export default async function ProjectTasksPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<{ view?: string }>;
}) {
  const [me, current, { id }, { view }] = await Promise.all([
    getMe(),
    getCurrentMembership(),
    params,
    searchParams,
  ]);
  if (!me || !current) redirect('/login');
  if (current.role === 'worker') redirect('/worker');

  const api = await getServerApi();
  const header = { 'x-company-id': current.companyId };
  const [projectRes, tasksRes, membersRes] = await Promise.all([
    api.GET('/api/v1/projects/{id}', { params: { header, path: { id } }, cache: 'no-store' }),
    api.GET('/api/v1/tasks', { params: { header, query: { projectId: id } }, cache: 'no-store' }),
    api.GET('/api/v1/members', { params: { header }, cache: 'no-store' }),
  ]);
  if (projectRes.response.status === 404 || !projectRes.data) notFound();
  if (!tasksRes.data) throw new Error(tasksRes.error?.message ?? 'Could not load tasks');
  const project = projectRes.data;

  const people = (membersRes.data?.items ?? [])
    .filter((m) => m.status === 'active')
    .map((m) => ({ id: m.id, name: m.name, role: m.role, employeeCode: m.employeeCode }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href={`/projects/${project.id}`}
          className="-ml-2 inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> {project.name}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Tasks</h1>
            <p className="text-sm text-muted-foreground">
              {project.taskCount === 0
                ? 'No tasks yet.'
                : `${project.tasksDone} of ${project.taskCount} top-level tasks done. Progress rolls up from subtasks.`}
            </p>
          </div>
          {project.progress !== null && <ProgressBar value={project.progress} className="w-56" />}
        </div>
      </div>
      <ProjectTasks
        companyId={current.companyId}
        projectId={project.id}
        view={view === 'board' ? 'board' : 'list'}
        tasks={tasksRes.data.items}
        people={people}
      />
    </div>
  );
}
