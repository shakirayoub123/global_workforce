import { CalendarCheck, CalendarDays, ListChecks } from 'lucide-react';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const COMING = [
  { icon: CalendarCheck, title: 'Check in and out', text: 'With your phone’s GPS at the site.' },
  { icon: ListChecks, title: 'Your tasks', text: 'What to work on today.' },
  { icon: CalendarDays, title: 'Leave', text: 'Ask for days off and see the answer.' },
];

/** A worker's home screen. The real worker screen (plan §8) comes with GPS attendance. */
export function WorkerHome({
  firstName,
  companyName,
  today,
}: {
  firstName: string;
  companyName: string;
  today: string;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-muted-foreground">{today}</p>
        <h1 className="text-2xl font-semibold tracking-tight">Welcome, {firstName}</h1>
        <p className="text-sm text-muted-foreground">You&apos;re signed in to {companyName}.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {COMING.map(({ icon: Icon, title, text }) => (
          <Card key={title}>
            <CardHeader>
              <div className="mb-2 flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="size-5" />
              </div>
              <CardTitle className="text-base">{title}</CardTitle>
              <CardDescription>{text} Coming soon.</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
    </div>
  );
}
