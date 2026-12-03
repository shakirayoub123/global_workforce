import { ShieldAlert } from 'lucide-react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { MembersTable } from '@/components/team/members-table';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Team' };

export default async function TeamPage() {
  const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
  if (!me || !current) redirect('/login');

  const header = (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Team</h1>
      <p className="text-sm text-muted-foreground">
        Everyone in {current.companyName}, and what they can do.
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
              Only admins and managers can see the team. Ask an admin if you need access.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const api = await getServerApi();
  const { data, error } = await api.GET('/api/v1/members', {
    params: { header: { 'x-company-id': current.companyId } },
    cache: 'no-store',
  });
  if (!data) throw new Error(error?.message ?? 'Could not load the team');

  return (
    <div className="flex flex-col gap-6">
      {header}
      <MembersTable
        initialMembers={data.items}
        companyId={current.companyId}
        currentUserId={me.user.id}
        canManage={current.role === 'admin'}
      />
    </div>
  );
}
