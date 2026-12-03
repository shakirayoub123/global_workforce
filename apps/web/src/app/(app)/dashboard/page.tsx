import { Building2, CalendarCheck, CalendarDays, FolderKanban, Users } from 'lucide-react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { StatCard } from '@/components/app/stat-card';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getMe } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Dashboard' };

const ROLE_LABEL = { admin: 'Admin', manager: 'Manager', worker: 'Worker' } as const;

/** Tiles fill in as each sprint ships the module behind them. */
const STATS = [
  { label: 'Active projects', icon: FolderKanban, hint: 'Projects and sites arrive in Sprint 2' },
  { label: 'Workers', icon: Users, hint: 'Worker profiles arrive in Sprint 2' },
  { label: 'Present today', icon: CalendarCheck, hint: 'GPS attendance arrives in Sprint 3' },
  { label: 'Pending leave', icon: CalendarDays, hint: 'Leave approvals arrive in Sprint 4' },
];

export default async function DashboardPage() {
  const me = await getMe(); // cached: same request as the layout
  if (!me) redirect('/login');

  const firstName = me.user.name.split(' ')[0];

  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome, {firstName}</h1>
        <p className="text-sm text-muted-foreground">
          Here&apos;s your workforce at a glance. Numbers appear as each module is set up.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {STATS.map((s) => (
          <StatCard key={s.label} label={s.label} value={null} hint={s.hint} icon={s.icon} />
        ))}
      </div>

      {me.memberships.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <div className="rounded-full bg-muted p-3 text-muted-foreground">
              <Building2 className="size-6" />
            </div>
            <div className="font-medium">You&apos;re not part of a company yet</div>
            <p className="max-w-sm text-sm text-muted-foreground">
              Setting up your company and inviting your team is coming next. Ask your admin for an
              invite if your company already uses Workforce.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Your companies</CardTitle>
            <CardDescription>Every company you belong to.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {me.memberships.map((m) => (
                <li key={m.companyId} className="flex items-center justify-between py-3">
                  <span className="font-medium">{m.companyName}</span>
                  <span className="flex items-center gap-2">
                    {m.status !== 'active' && <Badge variant="outline">{m.status}</Badge>}
                    <Badge variant="secondary">{ROLE_LABEL[m.role]}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
