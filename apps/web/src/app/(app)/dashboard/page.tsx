import { Building2 } from 'lucide-react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getMe } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Dashboard · Workforce' };

const ROLE_LABEL = { admin: 'Admin', manager: 'Manager', worker: 'Worker' } as const;

export default async function DashboardPage() {
  const me = await getMe(); // cached: same request as the layout
  if (!me) redirect('/login');

  const firstName = me.user.name.split(' ')[0];

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Welcome, {firstName}</h1>
        <p className="text-sm text-muted-foreground">
          Projects, attendance and workers will show up here as they are set up.
        </p>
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
                  <span className="text-sm text-muted-foreground">
                    {ROLE_LABEL[m.role]}
                    {m.status !== 'active' ? ` · ${m.status}` : ''}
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
