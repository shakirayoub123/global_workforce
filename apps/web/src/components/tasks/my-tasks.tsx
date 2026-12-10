import { TASK_STATUS_LABEL, type Task } from '@workforce/validators';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

const due = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC', // a calendar date, not an instant
});

/** Most urgent first: overdue, then by due date (none last), then by priority. */
const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 } as const;
function byUrgency(a: Task, b: Task) {
  if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
  if (a.dueDate !== b.dueDate) {
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
}

/** Worker screen: open tasks, most urgent first, and the last ones done (Night Shift theme). */
export function MyTasks({ tasks }: { tasks: Task[] }) {
  const open = tasks.filter((t) => t.status !== 'done').sort(byUrgency);
  const done = tasks
    .filter((t) => t.status === 'done')
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    .slice(0, 10);

  return (
    <div className="min-h-svh bg-[#0a0a0b] text-neutral-50 antialiased">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 pt-6 pb-28 sm:px-6">
        <Link
          href="/worker"
          className="inline-flex w-fit items-center gap-1.5 text-sm text-neutral-400 hover:text-neutral-100"
        >
          <ArrowLeft className="size-4" /> Home
        </Link>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">My tasks</h1>
          <p className="text-sm text-neutral-400">
            {open.length === 0
              ? 'Nothing open. Your manager will add tasks here.'
              : `${open.length} open · most urgent first`}
          </p>
        </div>

        {open.length > 0 && (
          <ul className="flex flex-col gap-2">
            {open.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </ul>
        )}

        {done.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-[11px] font-semibold tracking-[0.2em] text-neutral-500">
              RECENTLY DONE
            </h2>
            <ul className="flex flex-col gap-2 opacity-70">
              {done.map((t) => (
                <TaskRow key={t.id} task={t} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

function TaskRow({ task: t }: { task: Task }) {
  return (
    <li>
      <Link
        href={`/worker/tasks/${t.id}`}
        className="flex items-center gap-3 rounded-2xl border border-white/5 bg-[#111113] p-4 hover:border-white/15"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className={cn('font-medium', t.status === 'done' && 'line-through')}>{t.title}</p>
          <p className="flex flex-wrap gap-x-2 text-xs text-neutral-400">
            <span>{t.projectName}</span>
            {t.dueDate && (
              <span className={cn(t.overdue && 'font-semibold text-red-300')}>
                {t.overdue ? 'Overdue · ' : 'Due '}
                {due.format(new Date(`${t.dueDate}T00:00:00Z`))}
              </span>
            )}
            {(t.priority === 'urgent' || t.priority === 'high') && (
              <span className="text-orange-300">{t.priority === 'urgent' ? 'Urgent' : 'High'}</span>
            )}
          </p>
          <div className="flex items-center gap-2">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-lime-300"
                style={{ width: `${t.progress}%` }}
              />
            </div>
            <span className="text-xs text-neutral-400 tabular-nums">
              {t.status === 'done' ? TASK_STATUS_LABEL.done : `${t.progress}%`}
            </span>
          </div>
        </div>
        <ChevronRight className="size-4 shrink-0 text-neutral-500" />
      </Link>
    </li>
  );
}
