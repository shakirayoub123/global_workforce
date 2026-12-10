import { ShieldAlert } from 'lucide-react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ProjectsTable } from '@/components/projects/projects-table';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Projects' };

export default async function ProjectsPage() {
  const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
  if (!me || !current) redirect('/login');

  const header = (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
      <p className="text-sm text-muted-foreground">
        Every project {current.companyName} is working on. GPS sites arrive next (S2.3).
      </p>
    </div>
  );

  if (current.role === 'worker') {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Card className="max-w-lg">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert className="size-5 text-muted-foreground" /> No access
            </CardTitle>
            <CardDescription>
              Workers see their own tasks on the home screen. Only admins and managers see the full
              project list.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const api = await getServerApi();
  const { data, error } = await api.GET('/api/v1/projects', {
    params: { header: { 'x-company-id': current.companyId } },
    cache: 'no-store',
  });
  if (!data) throw new Error(error?.message ?? 'Could not load projects');

  return (
    <div className="flex flex-col gap-6">
      {header}
      <ProjectsTable initialProjects={data.items} canManage={current.role === 'admin'} />
    </div>
  );
}
