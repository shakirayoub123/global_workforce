'use client';

import {
  DAY_STATUS_LABEL,
  type AttendanceDay,
  type DayStatus,
  type Regularization,
} from '@workforce/validators';
import { ArrowLeft, Loader2, PencilLine } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const PILL: Record<DayStatus, string> = {
  present: 'bg-lime-300/15 text-lime-200',
  late: 'bg-orange-400/15 text-orange-200',
  half_day: 'bg-amber-400/15 text-amber-200',
  absent: 'bg-red-500/15 text-red-300',
  weekly_off: 'bg-white/5 text-neutral-400',
  holiday: 'bg-sky-400/15 text-sky-200',
  leave: 'bg-violet-400/15 text-violet-200',
};

const REQUEST_LABEL: Record<Regularization['status'], string> = {
  pending: 'Waiting for your manager',
  approved: 'Approved',
  rejected: 'Not approved',
  cancelled: 'Withdrawn',
};

/** Worker screen: last 30 days, ask to fix one, and the answers (Night Shift theme). */
export function MyAttendance({
  companyId,
  timezone,
  days,
  requests,
}: {
  companyId: string;
  timezone: string;
  /** Newest first. */
  days: AttendanceDay[];
  requests: Regularization[];
}) {
  const router = useRouter();
  const [fixing, setFixing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pendingDates = new Set(requests.filter((r) => r.status === 'pending').map((r) => r.date));

  const time = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat('en-IN', {
          hour: 'numeric',
          minute: '2-digit',
          timeZone: timezone,
        }).format(new Date(iso))
      : '—';
  const dateLabel = (date: string) =>
    new Intl.DateTimeFormat('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(`${date}T00:00:00Z`));

  async function cancel(r: Regularization) {
    setBusy(r.id);
    setError(null);
    const { error } = await api.POST('/api/v1/regularizations/{id}/cancel', {
      params: { header: { 'x-company-id': companyId }, path: { id: r.id } },
    });
    setBusy(null);
    if (error) setError(error.message);
    else router.refresh();
  }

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
          <h1 className="text-2xl font-semibold tracking-tight">My attendance</h1>
          <p className="text-sm text-neutral-400">
            The last 30 days. If a day is wrong, ask your manager to fix it.
          </p>
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </p>
        )}

        {requests.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-[11px] font-semibold tracking-[0.2em] text-neutral-500">
              MY REQUESTS
            </h2>
            <ul className="flex flex-col gap-2">
              {requests.slice(0, 10).map((r) => (
                <li
                  key={r.id}
                  className="rounded-2xl border border-white/5 bg-[#111113] p-4 text-sm"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium">{dateLabel(r.date)}</span>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-xs',
                        r.status === 'approved' && 'bg-lime-300/15 text-lime-200',
                        r.status === 'pending' && 'bg-amber-400/15 text-amber-200',
                        r.status === 'rejected' && 'bg-red-500/15 text-red-300',
                        r.status === 'cancelled' && 'bg-white/5 text-neutral-400',
                      )}
                    >
                      {REQUEST_LABEL[r.status]}
                    </span>
                  </div>
                  <p className="mt-1 text-neutral-400">
                    {r.checkInAt && `In ${time(r.checkInAt)}`}
                    {r.checkInAt && r.checkOutAt && ' · '}
                    {r.checkOutAt && `Out ${time(r.checkOutAt)}`} — {r.reason}
                  </p>
                  {r.decisionNote && (
                    <p className="mt-1 text-neutral-300">
                      {r.decidedByName}: “{r.decisionNote}”
                    </p>
                  )}
                  {r.byStaff && (
                    <p className="mt-1 text-neutral-500">Fixed by {r.requestedByName}</p>
                  )}
                  {r.status === 'pending' && (
                    <button
                      type="button"
                      disabled={busy === r.id}
                      onClick={() => void cancel(r)}
                      className="mt-2 text-xs text-neutral-400 underline-offset-4 hover:text-neutral-200 hover:underline"
                    >
                      Withdraw
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h2 className="text-[11px] font-semibold tracking-[0.2em] text-neutral-500">DAYS</h2>
          {days.length === 0 && <p className="text-sm text-neutral-500">No finished days yet.</p>}
          <ul className="flex flex-col gap-2">
            {days.map((d) => (
              <li key={d.date} className="rounded-2xl border border-white/5 bg-[#111113] p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">{dateLabel(d.date)}</p>
                    <p className="text-sm text-neutral-400">
                      {d.firstIn
                        ? `${time(d.firstIn)} – ${d.lastOut ? time(d.lastOut) : 'no check-out'}`
                        : '—'}
                      {d.regularized && ' · fixed'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={cn('rounded-full px-2.5 py-1 text-xs', PILL[d.status])}>
                      {DAY_STATUS_LABEL[d.status]}
                    </span>
                    {d.dayType === 'working' &&
                      (pendingDates.has(d.date) ? (
                        <span className="text-xs text-amber-200/80">Asked</span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Ask to fix ${d.date}`}
                          onClick={() => setFixing(fixing === d.date ? null : d.date)}
                          className="grid size-8 place-items-center rounded-full bg-white/5 text-neutral-300 hover:bg-white/10"
                        >
                          <PencilLine className="size-4" />
                        </button>
                      ))}
                  </div>
                </div>
                {fixing === d.date && (
                  <FixForm
                    companyId={companyId}
                    day={d}
                    defaultIn={d.firstIn ? time24(d.firstIn, timezone) : ''}
                    defaultOut={d.lastOut ? time24(d.lastOut, timezone) : ''}
                    onDone={() => {
                      setFixing(null);
                      router.refresh();
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** "HH:MM" (24 h) of an instant in the company's time zone, for a time input. */
function time24(iso: string, timezone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: timezone,
  }).format(new Date(iso));
}

function FixForm({
  companyId,
  day,
  defaultIn,
  defaultOut,
  onDone,
}: {
  companyId: string;
  day: AttendanceDay;
  defaultIn: string;
  defaultOut: string;
  onDone: () => void;
}) {
  const [checkIn, setCheckIn] = useState(defaultIn);
  const [checkOut, setCheckOut] = useState(defaultOut);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    // Send only what changes: an unchanged time stays as recorded.
    const body = {
      date: day.date,
      reason,
      ...(checkIn && checkIn !== defaultIn ? { checkIn } : {}),
      ...(checkOut && checkOut !== defaultOut ? { checkOut } : {}),
    };
    if (!('checkIn' in body) && !('checkOut' in body)) {
      setError('Change the check-in or check-out time.');
      return;
    }
    setPending(true);
    try {
      const { error } = await api.POST('/api/v1/regularizations', {
        params: { header: { 'x-company-id': companyId } },
        body,
      });
      if (error) setError(error.message);
      else onDone();
    } catch {
      setError('No signal. Try again when you are online.');
    } finally {
      setPending(false);
    }
  }

  const input =
    'h-11 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-neutral-100 focus:border-lime-300/60 focus:outline-none';
  return (
    <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-3 border-t border-white/5 pt-4">
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-xs text-neutral-400">
          Started at
          <input
            type="time"
            value={checkIn}
            onChange={(e) => setCheckIn(e.target.value)}
            className={input}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-neutral-400">
          Left at
          <input
            type="time"
            value={checkOut}
            onChange={(e) => setCheckOut(e.target.value)}
            className={input}
          />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-xs text-neutral-400">
        What happened?
        <textarea
          required
          minLength={5}
          maxLength={500}
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Phone battery died, forgot to check out"
          className={cn(input, 'h-auto py-2')}
        />
      </label>
      {error && <p className="text-sm text-red-300">{error}</p>}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-lime-300 font-semibold text-neutral-950 hover:bg-lime-200 disabled:opacity-70"
      >
        {pending && <Loader2 className="size-4 animate-spin" />} Ask to fix
      </button>
    </form>
  );
}
