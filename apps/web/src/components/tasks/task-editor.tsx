'use client';

import {
  TASK_PRIORITY_LABEL,
  TASK_STATUS_LABEL,
  type TaskDetail,
  type TaskPriority,
  type TaskStatus,
  type UpdateTaskRequest,
} from '@workforce/validators';
import { Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { AddTaskForm, type Person } from './project-tasks';
import {
  Assignees,
  DueDate,
  ProgressBar,
  selectClass,
  StatusPill,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from './task-bits';

type Draft = {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string;
  progress: number;
  assigneeIds: string[];
};

const toDraft = (t: TaskDetail): Draft => ({
  title: t.title,
  description: t.description ?? '',
  status: t.status,
  priority: t.priority,
  dueDate: t.dueDate ?? '',
  progress: t.progress,
  assigneeIds: t.assignees.map((a) => a.id),
});

/** Edit one task, pick its people, and manage its subtasks. */
export function TaskEditor({
  companyId,
  task,
  people,
}: {
  companyId: string;
  task: TaskDetail;
  people: Person[];
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => toDraft(task));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [key]: value }));
  };
  const hasSubtasks = task.subtaskCount > 0;
  const header = { 'x-company-id': companyId };

  async function onSave(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const before = toDraft(task);
    // Send only what changed: a worker may have moved the progress meanwhile.
    const body: UpdateTaskRequest = {};
    if (draft.title !== before.title) body.title = draft.title;
    if (draft.description !== before.description) body.description = draft.description || null;
    if (draft.status !== before.status) body.status = draft.status;
    if (draft.priority !== before.priority) body.priority = draft.priority;
    if (draft.dueDate !== before.dueDate) body.dueDate = draft.dueDate || null;
    if (!hasSubtasks && draft.progress !== before.progress) body.progress = draft.progress;
    if ([...draft.assigneeIds].sort().join() !== [...before.assigneeIds].sort().join()) {
      body.assigneeIds = draft.assigneeIds;
    }
    if (Object.keys(body).length === 0) {
      setPending(false);
      setSaved(true);
      return;
    }
    try {
      const { data, error } = await api.PATCH('/api/v1/tasks/{id}', {
        params: { header, path: { id: task.id } },
        body,
      });
      if (error) {
        setError(error.message);
      } else {
        setDraft(toDraft(data));
        setSaved(true);
        router.refresh();
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(false);
    }
  }

  async function onDelete() {
    const extra = hasSubtasks ? ' and all its subtasks' : '';
    if (!window.confirm(`Delete “${task.title}”${extra}?`)) return;
    const { error } = await api.DELETE('/api/v1/tasks/{id}', {
      params: { header, path: { id: task.id } },
    });
    if (error) setError(error.message);
    else
      router.push(task.parentId ? `/tasks/${task.parentId}` : `/projects/${task.projectId}/tasks`);
  }

  const toggleAssignee = (id: string) =>
    set(
      'assigneeIds',
      draft.assigneeIds.includes(id)
        ? draft.assigneeIds.filter((a) => a !== id)
        : [...draft.assigneeIds, id],
    );

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <CardTitle className="text-xl">{task.title}</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={task.status} />
                <DueDate task={task} />
                {task.overdue && <span className="text-xs text-destructive">Overdue</span>}
              </div>
            </div>
            <Button variant="ghost" size="sm" onClick={() => void onDelete()} title="Delete">
              <Trash2 className="size-4" />
            </Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSave} className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="t-title">Title</Label>
                <Input
                  id="t-title"
                  required
                  minLength={2}
                  maxLength={200}
                  value={draft.title}
                  onChange={(e) => set('title', e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="t-desc">Description</Label>
                <textarea
                  id="t-desc"
                  rows={4}
                  maxLength={5000}
                  value={draft.description}
                  onChange={(e) => set('description', e.target.value)}
                  placeholder="What needs doing, materials, safety notes…"
                  className="rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="t-status">Status</Label>
                  <select
                    id="t-status"
                    value={draft.status}
                    onChange={(e) => set('status', e.target.value as TaskStatus)}
                    className={selectClass}
                  >
                    {TASK_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {TASK_STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="t-priority">Priority</Label>
                  <select
                    id="t-priority"
                    value={draft.priority}
                    onChange={(e) => set('priority', e.target.value as TaskPriority)}
                    className={selectClass}
                  >
                    {TASK_PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {TASK_PRIORITY_LABEL[p]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="t-due">Due</Label>
                  <Input
                    id="t-due"
                    type="date"
                    value={draft.dueDate}
                    onChange={(e) => set('dueDate', e.target.value)}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="t-progress">Progress</Label>
                {hasSubtasks ? (
                  <div className="flex flex-col gap-1">
                    <ProgressBar value={task.progress} />
                    <p className="text-xs text-muted-foreground">
                      Worked out from its {task.subtaskCount} subtasks.
                    </p>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <input
                      id="t-progress"
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={draft.status === 'done' ? 100 : draft.progress}
                      disabled={draft.status === 'done'}
                      onChange={(e) => set('progress', Number(e.target.value))}
                      className="flex-1 accent-primary"
                    />
                    <span className="w-10 text-right text-sm tabular-nums">
                      {draft.status === 'done' ? 100 : draft.progress}%
                    </span>
                  </div>
                )}
              </div>
              <FormError message={error} />
              <div className="flex items-center gap-3">
                <Button type="submit" disabled={pending}>
                  {pending ? 'Saving…' : 'Save'}
                </Button>
                {saved && <span className="text-sm text-muted-foreground">Saved.</span>}
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Subtasks</CardTitle>
            <CardDescription>
              Split the work; this task&rsquo;s progress then follows its subtasks.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {task.subtasks.length > 0 && (
              <ul className="divide-y rounded-lg border">
                {task.subtasks.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                    <Link
                      href={`/tasks/${s.id}`}
                      className={cn(
                        'min-w-40 flex-1 font-medium hover:underline',
                        s.status === 'done' && 'text-muted-foreground line-through',
                      )}
                    >
                      {s.title}
                      {s.subtaskCount > 0 && (
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                          ({s.subtasksDone}/{s.subtaskCount})
                        </span>
                      )}
                    </Link>
                    <StatusPill status={s.status} />
                    <DueDate task={s} />
                    <Assignees people={s.assignees} />
                    <ProgressBar value={s.progress} className="w-32" />
                  </li>
                ))}
              </ul>
            )}
            <AddTaskForm
              companyId={companyId}
              projectId={task.projectId}
              parentId={task.id}
              people={people}
              placeholder="Add a subtask"
            />
          </CardContent>
        </Card>
      </div>

      <Card className="h-fit">
        <CardHeader>
          <CardTitle>People</CardTitle>
          <CardDescription>
            Assigned people see this task on their phone. Save to apply.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {people.length === 0 ? (
            <p className="text-sm text-muted-foreground">No one to assign yet.</p>
          ) : (
            <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto">
              {people.map((p) => (
                <li key={p.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent">
                    <input
                      type="checkbox"
                      checked={draft.assigneeIds.includes(p.id)}
                      onChange={() => toggleAssignee(p.id)}
                      className="size-4"
                    />
                    <span className="flex-1">{p.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {p.employeeCode ?? p.role}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
