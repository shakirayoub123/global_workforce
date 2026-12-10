'use client';

import {
  TASK_PRIORITY_LABEL,
  TASK_STATUS_LABEL,
  type MembershipRole,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from '@workforce/validators';
import { ChevronDown, ChevronRight, KanbanSquare, ListTree, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  Assignees,
  DueDate,
  PriorityLabel,
  ProgressBar,
  selectClass,
  StatusPill,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from './task-bits';

export type Person = {
  id: string;
  name: string;
  role: MembershipRole;
  employeeCode: string | null;
};

/** The project's tasks as an indented tree (list) or a board by status. */
export function ProjectTasks({
  companyId,
  projectId,
  view,
  tasks,
  people,
}: {
  companyId: string;
  projectId: string;
  view: 'list' | 'board';
  tasks: Task[];
  people: Person[];
}) {
  const tab = (v: 'list' | 'board', label: string, Icon: typeof ListTree) => (
    <Link
      href={`/projects/${projectId}/tasks${v === 'board' ? '?view=board' : ''}`}
      scroll={false}
      className={buttonVariants({ size: 'sm', variant: view === v ? 'secondary' : 'ghost' })}
    >
      <Icon className="size-4" /> {label}
    </Link>
  );

  return (
    <div className="flex flex-col gap-4">
      <AddTaskForm companyId={companyId} projectId={projectId} people={people} />
      <div className="flex gap-1">
        {tab('list', 'List', ListTree)}
        {tab('board', 'Board', KanbanSquare)}
      </div>
      {tasks.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Add the first task above. Break big work into subtasks from a task&rsquo;s page.
          </CardContent>
        </Card>
      ) : view === 'list' ? (
        <TaskTree tasks={tasks} />
      ) : (
        <TaskBoard companyId={companyId} tasks={tasks} />
      )}
    </div>
  );
}

/* ---------- Adding ---------- */

export function AddTaskForm({
  companyId,
  projectId,
  parentId,
  people,
  placeholder = 'Add a task, e.g. Cast the first-floor slab',
}: {
  companyId: string;
  projectId: string;
  parentId?: string;
  people: Person[];
  placeholder?: string;
}) {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [assignee, setAssignee] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const { error } = await api.POST('/api/v1/tasks', {
        params: { header: { 'x-company-id': companyId } },
        body: {
          projectId,
          ...(parentId ? { parentId } : {}),
          title,
          priority,
          ...(dueDate ? { dueDate } : {}),
          assigneeIds: assignee ? [assignee] : [],
        },
      });
      if (error) {
        setError(error.message);
      } else {
        setTitle('');
        setDueDate('');
        setAssignee('');
        setPriority('medium');
        router.refresh();
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          required
          minLength={2}
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={placeholder}
          aria-label="Task title"
          className="min-w-56 flex-1"
        />
        <select
          aria-label="Assign to"
          value={assignee}
          onChange={(e) => setAssignee(e.target.value)}
          className={selectClass}
        >
          <option value="">Nobody yet</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.employeeCode ? ` (${p.employeeCode})` : ''}
            </option>
          ))}
        </select>
        <select
          aria-label="Priority"
          value={priority}
          onChange={(e) => setPriority(e.target.value as TaskPriority)}
          className={selectClass}
        >
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {TASK_PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
        <Input
          type="date"
          aria-label="Due date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          className="w-auto"
        />
        <Button type="submit" disabled={pending}>
          <Plus className="size-4" /> {pending ? 'Adding…' : 'Add'}
        </Button>
      </div>
      <FormError message={error} />
    </form>
  );
}

/* ---------- List (tree) ---------- */

function TaskTree({ tasks }: { tasks: Task[] }) {
  const children = new Map<string | null, Task[]>();
  for (const t of tasks) {
    const list = children.get(t.parentId) ?? [];
    list.push(t);
    children.set(t.parentId, list);
  }
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setClosed((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rows: { task: Task; depth: number }[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const t of children.get(parentId) ?? []) {
      rows.push({ task: t, depth });
      if (!closed.has(t.id)) walk(t.id, depth + 1);
    }
  };
  walk(null, 0);

  return (
    <Card className="py-0">
      <CardContent className="overflow-x-auto px-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/40 text-left">
              <th className="p-2 pl-4 font-medium">Task</th>
              <th className="p-2 font-medium">Status</th>
              <th className="hidden p-2 font-medium sm:table-cell">Priority</th>
              <th className="p-2 font-medium">Due</th>
              <th className="hidden p-2 font-medium md:table-cell">People</th>
              <th className="w-40 p-2 pr-4 font-medium">Progress</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ task: t, depth }) => (
              <tr key={t.id} className="border-b last:border-0 hover:bg-muted/30">
                <td className="p-2 pl-4">
                  <div className="flex items-center gap-1" style={{ paddingLeft: depth * 20 }}>
                    {t.subtaskCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => toggle(t.id)}
                        aria-label={closed.has(t.id) ? 'Show subtasks' : 'Hide subtasks'}
                        className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-accent"
                      >
                        {closed.has(t.id) ? (
                          <ChevronRight className="size-4" />
                        ) : (
                          <ChevronDown className="size-4" />
                        )}
                      </button>
                    ) : (
                      <span className="size-5" />
                    )}
                    <Link
                      href={`/tasks/${t.id}`}
                      className={cn(
                        'font-medium hover:underline',
                        t.status === 'done' && 'text-muted-foreground line-through',
                      )}
                    >
                      {t.title}
                    </Link>
                    {t.subtaskCount > 0 && (
                      <span className="text-xs text-muted-foreground">
                        {t.subtasksDone}/{t.subtaskCount}
                      </span>
                    )}
                  </div>
                </td>
                <td className="p-2">
                  <StatusPill status={t.status} />
                </td>
                <td className="hidden p-2 sm:table-cell">
                  <PriorityLabel priority={t.priority} />
                </td>
                <td className="p-2">
                  <DueDate task={t} />
                </td>
                <td className="hidden p-2 md:table-cell">
                  <Assignees people={t.assignees} />
                </td>
                <td className="p-2 pr-4">
                  <ProgressBar value={t.progress} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

/* ---------- Board ---------- */

function TaskBoard({ companyId, tasks }: { companyId: string; tasks: Task[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const titles = new Map(tasks.map((t) => [t.id, t.title]));

  async function move(task: Task, status: TaskStatus) {
    setError(null);
    const { error } = await api.PATCH('/api/v1/tasks/{id}', {
      params: { header: { 'x-company-id': companyId }, path: { id: task.id } },
      body: { status },
    });
    if (error) setError(error.message);
    else router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <FormError message={error} />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {TASK_STATUSES.map((status) => {
          const column = tasks.filter((t) => t.status === status);
          return (
            <section key={status} className="flex flex-col gap-2 rounded-xl bg-muted/40 p-2">
              <h2 className="flex items-center justify-between px-1 text-sm font-medium">
                {TASK_STATUS_LABEL[status]}
                <span className="text-xs text-muted-foreground tabular-nums">{column.length}</span>
              </h2>
              {column.map((t) => (
                <article key={t.id} className="flex flex-col gap-2 rounded-lg border bg-card p-3">
                  {t.parentId && (
                    <p className="line-clamp-1 text-xs text-muted-foreground">
                      ↳ {titles.get(t.parentId) ?? 'Subtask'}
                    </p>
                  )}
                  <Link href={`/tasks/${t.id}`} className="text-sm font-medium hover:underline">
                    {t.title}
                  </Link>
                  <div className="flex items-center justify-between gap-2">
                    <PriorityLabel priority={t.priority} />
                    <DueDate task={t} />
                  </div>
                  <ProgressBar value={t.progress} />
                  <div className="flex items-center justify-between gap-2">
                    <Assignees people={t.assignees} />
                    <select
                      aria-label={`Move ${t.title}`}
                      value={t.status}
                      onChange={(e) => void move(t, e.target.value as TaskStatus)}
                      className={cn(selectClass, 'h-7 text-xs')}
                    >
                      {TASK_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {TASK_STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </div>
                </article>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
