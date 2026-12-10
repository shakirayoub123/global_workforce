import { PROJECT_STATUS_LABEL, type ProjectSite } from '@workforce/validators';
import { ArrowLeft, ListChecks, MapPin } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ProjectDetailForm } from '@/components/projects/project-detail-form';
import { ProjectMembersPanel } from '@/components/projects/project-members-panel';
import { ProjectSitesPanel } from '@/components/projects/project-sites-panel';
import { ProgressBar } from '@/components/tasks/task-bits';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Project' };

type Params = Promise<{ id: string }>;

export default async function ProjectDetailPage({ params }: { params: Params }) {
  const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
  if (!me || !current) redirect('/login');
  if (current.role === 'worker') notFound();

  const { id } = await params;
  const api = await getServerApi();
  const header = { 'x-company-id': current.companyId };
  const canEdit = current.role === 'admin';
  const [projectRes, membersRes, sitesRes, allMembersRes] = await Promise.all([
    api.GET('/api/v1/projects/{id}', {
      params: { header, path: { id } },
      cache: 'no-store',
    }),
    api.GET('/api/v1/projects/{id}/members', {
      params: { header, path: { id } },
      cache: 'no-store',
    }),
    api.GET('/api/v1/projects/{id}/sites', {
      params: { header, path: { id } },
      cache: 'no-store',
    }),
    // Pool of people who can be added — the whole company roster.
    api.GET('/api/v1/members', { params: { header }, cache: 'no-store' }),
  ]);
  if (projectRes.response.status === 404 || !projectRes.data) notFound();
  const project = projectRes.data;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/projects"
          className="-ml-2 inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Back to projects
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          {project.color && (
            <span
              aria-hidden
              className="size-3 rounded-full ring-1 ring-border"
              style={{ backgroundColor: project.color }}
            />
          )}
          <h1 className="text-2xl font-semibold tracking-tight">{project.name}</h1>
          {project.type === 'gps' && (
            <Badge>
              <MapPin className="mr-1 size-3" /> GPS
            </Badge>
          )}
          <Badge variant="secondary">{PROJECT_STATUS_LABEL[project.status]}</Badge>
        </div>
        {project.code && (
          <p className="font-mono text-xs text-muted-foreground">Code {project.code}</p>
        )}
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <CardTitle>Tasks</CardTitle>
            <CardDescription>
              {project.taskCount === 0
                ? 'No tasks yet. Plan the work and assign it to workers.'
                : `${project.tasksDone} of ${project.taskCount} top-level tasks done.`}
            </CardDescription>
          </div>
          <Link
            href={`/projects/${project.id}/tasks`}
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            <ListChecks className="size-4" /> Open tasks
          </Link>
        </CardHeader>
        {project.progress !== null && (
          <CardContent>
            <ProgressBar value={project.progress} />
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent>
          <ProjectDetailForm project={project} companyId={current.companyId} canEdit={canEdit} />
        </CardContent>
      </Card>

      <ProjectSitesPanel
        projectId={project.id}
        companyId={current.companyId}
        canEdit={canEdit}
        // openapi-typescript widens the Zod tuple to `number[]`; the server
        // already Zod-validated so the shape is exactly ProjectSite.
        initialSites={(sitesRes.data?.items ?? []) as ProjectSite[]}
      />

      <ProjectMembersPanel
        projectId={project.id}
        companyId={current.companyId}
        canEdit={canEdit}
        initialMembers={membersRes.data?.items ?? []}
        candidates={allMembersRes.data?.items ?? []}
      />
    </div>
  );
}
