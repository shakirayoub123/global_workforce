'use client';

import type { TaskComment } from '@workforce/validators';
import { Loader2, Send } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/**
 * A task's conversation. `dark` styles it for the worker screens (Night Shift theme);
 * otherwise it follows the staff app's theme.
 */
export function TaskComments({
  companyId,
  taskId,
  comments,
  timezone,
  dark = false,
}: {
  companyId: string;
  taskId: string;
  comments: TaskComment[];
  /** The company's zone, so server and browser render the same times. */
  timezone: string;
  dark?: boolean;
}) {
  const when = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timezone,
  });
  const router = useRouter();
  const [body, setBody] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const { error } = await api.POST('/api/v1/tasks/{id}/comments', {
        params: { header: { 'x-company-id': companyId }, path: { id: taskId } },
        body: { body },
      });
      if (error) {
        setError(error.message);
      } else {
        setBody('');
        router.refresh();
      }
    } catch {
      setError(dark ? 'No signal. Try again when you are online.' : 'Could not reach the server.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {comments.length === 0 ? (
        <p className={cn('text-sm', dark ? 'text-neutral-500' : 'text-muted-foreground')}>
          No comments yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {comments.map((c) => (
            <li
              key={c.id}
              className={cn(
                'max-w-[85%] rounded-2xl px-3 py-2 text-sm',
                c.mine ? 'self-end' : 'self-start',
                dark
                  ? c.mine
                    ? 'bg-lime-300/15 text-lime-50'
                    : 'bg-white/5 text-neutral-100'
                  : c.mine
                    ? 'bg-primary/10'
                    : 'bg-muted',
              )}
            >
              <p className={cn('text-xs', dark ? 'text-neutral-400' : 'text-muted-foreground')}>
                {c.mine ? 'You' : c.authorName} · {when.format(new Date(c.createdAt))}
              </p>
              <p className="whitespace-pre-wrap">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={onSubmit} className="flex items-end gap-2">
        <textarea
          required
          rows={2}
          maxLength={2000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write a comment"
          aria-label="Comment"
          className={cn(
            'min-h-11 flex-1 rounded-xl border px-3 py-2 text-sm outline-none',
            dark
              ? 'border-white/10 bg-white/5 text-neutral-100 focus:border-lime-300/60'
              : 'border-input bg-transparent focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30',
          )}
        />
        <button
          type="submit"
          disabled={pending || !body.trim()}
          aria-label="Send comment"
          className={cn(
            'grid size-11 shrink-0 place-items-center rounded-xl disabled:opacity-50',
            dark
              ? 'bg-lime-300 text-neutral-950 hover:bg-lime-200'
              : 'bg-primary text-primary-foreground hover:bg-primary/90',
          )}
        >
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        </button>
      </form>
      {error && (
        <p className={cn('text-sm', dark ? 'text-red-300' : 'text-destructive')}>{error}</p>
      )}
    </div>
  );
}
