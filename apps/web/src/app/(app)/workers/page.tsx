import { ShieldAlert } from 'lucide-react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { WorkersTable } from '@/components/workers/workers-table';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Workers' };

export default async function WorkersPage() {
  const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
  if (!me || !current) redirect('/login');

  const header = (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Workers</h1>
      <p className="text-sm text-muted-foreground">
        Everyone on {current.companyName}&rsquo;s payroll. Admins can add workers and edit their
        profile; managers can view.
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
              Only admins and managers see the worker list. Ask an admin if you need access.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const api = await getServerApi();
  const tenantHeader = { 'x-company-id': current.companyId };
  const { data, error } = await api.GET('/api/v1/workers', {
    params: { header: tenantHeader },
    cache: 'no-store',
  });
  if (!data) throw new Error(error?.message ?? 'Could not load workers');

  return (
    <div className="flex flex-col gap-6">
      {header}
      <WorkersTable
        // openapi-typescript widens tuples/nullability; server already Zod-validated (D-099).
        initialWorkers={data.items as unknown as import('@workforce/validators').Worker[]}
        companyId={current.companyId}
        companyCode={current.companySlug}
        canManage={current.role === 'admin'}
      />
    </div>
  );
}
