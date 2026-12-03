import { Building2, CalendarCheck, CalendarDays, FolderKanban, Users } from 'lucide-react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GettingStarted, type SetupStep } from '@/components/app/getting-started';
import { StatCard } from '@/components/app/stat-card';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getMe } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Dashboard' };

const ROLE_LABEL = { admin: 'Admin', manager: 'Manager', worker: 'Worker' } as const;

/** Tiles fill in as each sprint ships the module behind them. */
const STATS = [
  {
    label: 'Active projects',
    icon: FolderKanban,
    tone: 1,
    hint: 'Projects and sites arrive in Sprint 2',
  },
  { label: 'Workers', icon: Users, tone: 2, hint: 'Worker profiles arrive in Sprint 2' },
  {
    label: 'Present today',
    icon: CalendarCheck,
    tone: 3,
    hint: 'GPS attendance arrives in Sprint 3',
  },
  {
    label: 'Pending leave',
    icon: CalendarDays,
    tone: 5,
    hint: 'Leave approvals arrive in Sprint 4',
  },
] as const;

/** Today's date in the companies' default time zone (company time zones come with company setup). */
function today(): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());
}

export default async function DashboardPage() {
  const me = await getMe(); // cached: same request as the layout
  if (!me) redirect('/login');

  const firstName = me.user.name.split(' ')[0];
  const hasCompany = me.memberships.length > 0;

  const steps: SetupStep[] = [
    { title: 'Create your account', description: 'You’re signed in.', done: true },
    {
      title: 'Set up your company',
      description: 'Company name, time zone and your 14-day trial.',
      done: hasCompany,
      available: 'Sprint 1',
    },
    {
      title: 'Add a project site',
      description: 'Draw the site boundary on the map for GPS check-ins.',
      done: false,
      available: 'Sprint 2',
    },
    {
      title: 'Add your workers',
      description: 'One by one or import from Excel.',
      done: false,
      available: 'Sprint 2',
    },
    {
      title: 'First GPS check-in',
      description: 'A worker checks in from inside the site.',
      done: false,
      available: 'Sprint 3',
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Welcome, {firstName}</h1>
          <p className="text-sm text-muted-foreground">
            Here&apos;s your workforce at a glance. Numbers appear as each module is set up.
          </p>
        </div>
        <p className="text-sm text-muted-foreground">{today()}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {STATS.map((s) => (
          <StatCard
            key={s.label}
            label={s.label}
            value={null}
            hint={s.hint}
            icon={s.icon}
            tone={s.tone}
          />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <GettingStarted steps={steps} />
        </div>

        <div className="lg:col-span-2">
          {hasCompany ? (
            <Card className="h-full">
              <CardHeader>
                <CardTitle>Your companies</CardTitle>
                <CardDescription>Every company you belong to.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="divide-y">
                  {me.memberships.map((m) => (
                    <li key={m.companyId} className="flex items-center gap-3 py-3">
                      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Building2 className="size-4" />
                      </div>
                      <span className="min-w-0 flex-1 truncate font-medium">{m.companyName}</span>
                      {m.status !== 'active' && <Badge variant="outline">{m.status}</Badge>}
                      <Badge variant="secondary">{ROLE_LABEL[m.role]}</Badge>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : (
            <Card className="h-full">
              <CardContent className="flex h-full flex-col items-center justify-center gap-3 py-10 text-center">
                <div className="rounded-full bg-primary/10 p-3 text-primary">
                  <Building2 className="size-6" />
                </div>
                <div className="font-medium">You&apos;re not part of a company yet</div>
                <p className="max-w-sm text-sm text-muted-foreground">
                  Setting up your company and inviting your team is coming next. Ask your admin for
                  an invite if your company already uses Workforce.
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
