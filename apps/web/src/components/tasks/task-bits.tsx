import {
  TASK_PRIORITY_LABEL,
  TASK_STATUS_LABEL,
  type Task,
  type TaskAssignee,
  type TaskPriority,
  type TaskStatus,
} from '@workforce/validators';
import { cn } from '@/lib/utils';

/** Small display pieces shared by the task list, board and detail page. */

export const STATUS_CLASS: Record<TaskStatus, string> = {
  todo: 'bg-muted text-muted-foreground',
  in_progress: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-400',
  blocked: 'bg-destructive/15 text-destructive',
  done: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-400',
};

const PRIORITY_CLASS: Record<TaskPriority, string> = {
  low: 'text-muted-foreground',
  medium: 'text-foreground',
  high: 'text-orange-700 dark:text-orange-400',
  urgent: 'font-semibold text-destructive',
};

export const TASK_STATUSES: TaskStatus[] = ['todo', 'in_progress', 'blocked', 'done'];
export const TASK_PRIORITIES: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];

export const selectClass =
  'h-8 rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30';

export function StatusPill({ status }: { status: TaskStatus }) {
  return (
    <span
      className={cn('rounded-full px-2 py-0.5 text-xs whitespace-nowrap', STATUS_CLASS[status])}
    >
      {TASK_STATUS_LABEL[status]}
    </span>
  );
}

export function PriorityLabel({ priority }: { priority: TaskPriority }) {
  return (
    <span className={cn('text-xs', PRIORITY_CLASS[priority])}>{TASK_PRIORITY_LABEL[priority]}</span>
  );
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div
        className="h-1.5 w-full min-w-12 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={cn('h-full rounded-full', value === 100 ? 'bg-emerald-500' : 'bg-primary')}
          style={{ width: `${value}%` }}
        />
      </div>
      <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">{value}%</span>
    </div>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

export function Assignees({ people }: { people: TaskAssignee[] }) {
  if (people.length === 0) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <div className="flex -space-x-1.5" title={people.map((p) => p.name).join(', ')}>
      {people.slice(0, 4).map((p) => (
        <span
          key={p.id}
          className="grid size-6 place-items-center rounded-full bg-secondary text-[10px] font-semibold ring-2 ring-card"
        >
          {initials(p.name)}
        </span>
      ))}
      {people.length > 4 && (
        <span className="grid size-6 place-items-center rounded-full bg-muted text-[10px] ring-2 ring-card">
          +{people.length - 4}
        </span>
      )}
    </div>
  );
}

const dueFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC', // a calendar date, not an instant
});

export function DueDate({ task }: { task: Pick<Task, 'dueDate' | 'overdue'> }) {
  if (!task.dueDate) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <span
      className={cn('text-xs tabular-nums', task.overdue && 'font-medium text-destructive')}
      title={task.overdue ? 'Overdue' : undefined}
    >
      {dueFormat.format(new Date(`${task.dueDate}T00:00:00Z`))}
    </span>
  );
}
