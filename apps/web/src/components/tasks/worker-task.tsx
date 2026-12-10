'use client';

import {
  TASK_PRIORITY_LABEL,
  TASK_STATUS_LABEL,
  type TaskComment,
  type TaskDetail,
  type TaskStatus,
} from '@workforce/validators';
import { ArrowLeft, Check, CircleSlash, Loader2, Play } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { TaskComments } from './task-comments';

const due = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC', // a calendar date, not an instant
});

/** Worker screen for one task: big buttons for status, a progress slider, comments. */
export function WorkerTask({
  companyId,
  timezone,
  task,
  comments,
}: {
  companyId: string;
  timezone: string;
  task: TaskDetail;
  comments: TaskComment[];
}) {
  const router = useRouter();
  const [progress, setProgress] = useState(task.progress);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasSubtasks = task.subtaskCount > 0;

  async function update(key: string, body: { status?: TaskStatus; progress?: number }) {
    setBusy(key);
    setError(null);
    try {
      const { error } = await api.PATCH('/api/v1/tasks/{id}', {
        params: { header: { 'x-company-id': companyId }, path: { id: task.id } },
        body,
      });
      if (error) setError(error.message);
      else router.refresh();
    } catch {
      setError('No signal. Try again when you are online.');
    } finally {
      setBusy(null);
    }
  }

  const action = (
    key: string,
    label: string,
    Icon: typeof Play,
    status: TaskStatus,
    className: string,
  ) => (
    <button
      type="button"
      disabled={busy !== null}
      onClick={() => void update(key, { status })}
      className={cn(
        'inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl font-semibold disabled:opacity-60',
        className,
      )}
    >
      {busy === key ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
      {label}
    </button>
  );

  return (
    <div className="min-h-svh bg-[#0a0a0b] text-neutral-50 antialiased">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 pt-6 pb-28 sm:px-6">
        <Link
          href="/worker/tasks"
          className="inline-flex w-fit items-center gap-1.5 text-sm text-neutral-400 hover:text-neutral-100"
        >
          <ArrowLeft className="size-4" /> My tasks
        </Link>

        <div className="flex flex-col gap-2">
          <p className="text-[11px] font-semibold tracking-[0.2em] text-neutral-500">
            {task.projectName.toUpperCase()}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">{task.title}</h1>
          <p className="flex flex-wrap gap-x-3 text-sm text-neutral-400">
            <span>{TASK_STATUS_LABEL[task.status]}</span>
            <span>{TASK_PRIORITY_LABEL[task.priority]} priority</span>
            {task.dueDate && (
              <span className={cn(task.overdue && 'font-semibold text-red-300')}>
                {task.overdue ? 'Overdue, was due ' : 'Due '}
                {due.format(new Date(`${task.dueDate}T00:00:00Z`))}
              </span>
            )}
          </p>
          {task.description && (
            <p className="whitespace-pre-wrap text-sm text-neutral-300">{task.description}</p>
          )}
        </div>

        <section className="flex flex-col gap-3 rounded-2xl border border-white/5 bg-[#111113] p-4">
          <div className="flex gap-2">
            {task.status !== 'in_progress' &&
              task.status !== 'done' &&
              action('start', 'Start', Play, 'in_progress', 'bg-white/10 hover:bg-white/15')}
            {task.status !== 'done' &&
              action(
                'done',
                'Mark done',
                Check,
                'done',
                'bg-lime-300 text-neutral-950 hover:bg-lime-200',
              )}
            {task.status === 'done' &&
              action('reopen', 'Reopen', Play, 'in_progress', 'bg-white/10 hover:bg-white/15')}
          </div>
          {task.status !== 'done' && task.status !== 'blocked' && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void update('blocked', { status: 'blocked' })}
              className="inline-flex items-center justify-center gap-2 text-sm text-red-300/90 hover:text-red-200"
            >
              <CircleSlash className="size-4" /> I&rsquo;m stuck (tell why in a comment)
            </button>
          )}

          {!hasSubtasks && task.status !== 'done' && (
            <div className="flex flex-col gap-2 pt-2">
              <label htmlFor="w-progress" className="text-xs text-neutral-400">
                How far along?
              </label>
              <div className="flex items-center gap-3">
                <input
                  id="w-progress"
                  type="range"
                  min={0}
                  max={100}
                  step={10}
                  value={progress}
                  onChange={(e) => setProgress(Number(e.target.value))}
                  className="flex-1 accent-lime-300"
                />
                <span className="w-12 text-right text-lg font-semibold tabular-nums">
                  {progress}%
                </span>
              </div>
              {progress !== task.progress && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void update('progress', { progress })}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-white/10 font-medium hover:bg-white/15 disabled:opacity-60"
                >
                  {busy === 'progress' && <Loader2 className="size-4 animate-spin" />} Save progress
                </button>
              )}
            </div>
          )}
          {hasSubtasks && (
            <p className="text-sm text-neutral-400">
              {task.progress}% · {task.subtasksDone} of {task.subtaskCount} parts done
            </p>
          )}
          {error && <p className="text-sm text-red-300">{error}</p>}
        </section>

        {task.subtasks.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-[11px] font-semibold tracking-[0.2em] text-neutral-500">PARTS</h2>
            <ul className="flex flex-col gap-1.5">
              {task.subtasks.map((s) => (
                <li
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-white/5 px-3 py-2 text-sm"
                >
                  <span className={cn(s.status === 'done' && 'text-neutral-500 line-through')}>
                    {s.title}
                  </span>
                  <span className="text-xs text-neutral-400 tabular-nums">{s.progress}%</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h2 className="text-[11px] font-semibold tracking-[0.2em] text-neutral-500">COMMENTS</h2>
          <TaskComments
            companyId={companyId}
            taskId={task.id}
            comments={comments}
            timezone={timezone}
            dark
          />
        </section>
      </div>
    </div>
  );
}
