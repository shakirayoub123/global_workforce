'use client';

import type { Leave, LeaveBalance, LeaveType } from '@workforce/validators';
import { ArrowLeft, Loader2, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { leaveDates, leaveDays } from '@/lib/leave';
import { cn } from '@/lib/utils';

const STATUS_LABEL: Record<Leave['status'], string> = {
  pending: 'Waiting for your manager',
  approved: 'Approved',
  rejected: 'Not approved',
  cancelled: 'Cancelled',
};

/** Worker screen: what is left, ask for leave, and the answers (Night Shift theme). */
export function MyLeave({
  companyId,
  workerMembershipId,
  today,
  year,
  balances,
  leaves,
  types,
}: {
  companyId: string;
  /** The current worker's membership id. Sent with POST /leaves so the request works even when
   *  an admin cookie happens to shadow the worker session in the same browser — the backend
   *  treats it as a request for this worker in both paths. */
  workerMembershipId: string;
  today: string;
  year: number;
  balances: LeaveBalance[];
  leaves: Leave[];
  types: LeaveType[];
}) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function cancel(l: Leave) {
    if (!window.confirm(`Cancel your ${l.leaveTypeName} (${leaveDates(l)})?`)) return;
    setBusy(l.id);
    setError(null);
    try {
      const { error } = await api.POST('/api/v1/leaves/{id}/cancel', {
        params: { header: { 'x-company-id': companyId }, path: { id: l.id } },
      });
      if (error) setError(error.message);
      else router.refresh();
    } catch {
      setError('No signal. Try again when you are online.');
    } finally {
      setBusy(null);
    }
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
        <div className="flex items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">My leave</h1>
            <p className="text-sm text-neutral-400">Days left in {year}.</p>
          </div>
          {!asking && (
            <button
              type="button"
              onClick={() => setAsking(true)}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-lime-300 px-4 font-semibold text-neutral-950 hover:bg-lime-200"
            >
              <Plus className="size-4" /> Ask for leave
            </button>
          )}
        </div>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {balances.map((b) => (
            <div
              key={b.leaveTypeId}
              className="flex flex-col gap-1 rounded-2xl border border-white/5 bg-[#111113] p-4"
            >
              <span className="text-[11px] font-semibold tracking-[0.2em] text-neutral-500">
                {b.leaveTypeCode}
              </span>
              <span className="text-3xl font-semibold tabular-nums">
                {b.available === null ? b.used : b.available}
              </span>
              <span className="text-xs text-neutral-400">
                {b.available === null
                  ? `${b.leaveTypeName} taken`
                  : `${b.leaveTypeName} left of ${b.quota}`}
                {b.pending > 0 && ` · ${b.pending} waiting`}
              </span>
            </div>
          ))}
        </section>

        {asking && (
          <AskForm
            companyId={companyId}
            workerMembershipId={workerMembershipId}
            today={today}
            types={types}
            balances={balances}
            onCancel={() => setAsking(false)}
            onDone={() => {
              setAsking(false);
              router.refresh();
            }}
          />
        )}

        {error && (
          <p role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </p>
        )}

        <section className="flex flex-col gap-2">
          <h2 className="text-[11px] font-semibold tracking-[0.2em] text-neutral-500">
            MY REQUESTS
          </h2>
          {leaves.length === 0 && <p className="text-sm text-neutral-500">No leave yet.</p>}
          <ul className="flex flex-col gap-2">
            {leaves.map((l) => {
              const canCancel =
                l.status === 'pending' || (l.status === 'approved' && l.from > today);
              return (
                <li
                  key={l.id}
                  className="rounded-2xl border border-white/5 bg-[#111113] p-4 text-sm"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium">
                      {l.leaveTypeName} · {leaveDates(l)}
                    </span>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-xs',
                        l.status === 'approved' && 'bg-lime-300/15 text-lime-200',
                        l.status === 'pending' && 'bg-amber-400/15 text-amber-200',
                        l.status === 'rejected' && 'bg-red-500/15 text-red-300',
                        l.status === 'cancelled' && 'bg-white/5 text-neutral-400',
                      )}
                    >
                      {STATUS_LABEL[l.status]}
                    </span>
                  </div>
                  <p className="mt-1 text-neutral-400">
                    {leaveDays(l.days)} — {l.reason}
                  </p>
                  {l.decisionNote && (
                    <p className="mt-1 text-neutral-300">
                      {l.decidedByName}: “{l.decisionNote}”
                    </p>
                  )}
                  {l.byStaff && (
                    <p className="mt-1 text-neutral-500">Recorded by {l.requestedByName}</p>
                  )}
                  {canCancel && (
                    <button
                      type="button"
                      disabled={busy === l.id}
                      onClick={() => void cancel(l)}
                      className="mt-2 text-xs text-neutral-400 underline-offset-4 hover:text-neutral-200 hover:underline"
                    >
                      {l.status === 'pending' ? 'Withdraw' : 'Cancel leave'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}

function AskForm({
  companyId,
  workerMembershipId,
  today,
  types,
  balances,
  onCancel,
  onDone,
}: {
  companyId: string;
  workerMembershipId: string;
  today: string;
  types: LeaveType[];
  balances: LeaveBalance[];
  onCancel: () => void;
  onDone: () => void;
}) {
  const [leaveTypeId, setLeaveTypeId] = useState(types[0]?.id ?? '');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [halfDay, setHalfDay] = useState(false);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = balances.find((b) => b.leaveTypeId === leaveTypeId);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const { error } = await api.POST('/api/v1/leaves', {
        params: { header: { 'x-company-id': companyId } },
        body: {
          workerId: workerMembershipId,
          leaveTypeId,
          from,
          to: halfDay ? from : to,
          halfDay,
          reason,
        },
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
    'h-11 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-neutral-100 focus:border-lime-300/60 focus:outline-none [color-scheme:dark]';
  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#111113] p-4"
    >
      <label className="flex flex-col gap-1 text-xs text-neutral-400">
        Type of leave
        <select
          required
          value={leaveTypeId}
          onChange={(e) => setLeaveTypeId(e.target.value)}
          className={input}
        >
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        {left && left.available !== null && (
          <span className="text-neutral-500">{leaveDays(left.available)} left</span>
        )}
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-xs text-neutral-400">
          From
          <input
            type="date"
            required
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              if (to < e.target.value) setTo(e.target.value);
            }}
            className={input}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-neutral-400">
          To
          <input
            type="date"
            required
            disabled={halfDay}
            min={from}
            value={halfDay ? from : to}
            onChange={(e) => setTo(e.target.value)}
            className={cn(input, 'disabled:opacity-50')}
          />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm text-neutral-300">
        <input
          type="checkbox"
          checked={halfDay}
          onChange={(e) => setHalfDay(e.target.checked)}
          className="size-4 accent-lime-300"
        />
        Only half a day
      </label>
      <label className="flex flex-col gap-1 text-xs text-neutral-400">
        Reason
        <textarea
          required
          minLength={3}
          maxLength={500}
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Fever, sister's wedding"
          className={cn(input, 'h-auto py-2')}
        />
      </label>
      <p className="text-xs text-neutral-500">Weekly offs and holidays are not counted.</p>
      {error && <p className="text-sm text-red-300">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-lime-300 font-semibold text-neutral-950 hover:bg-lime-200 disabled:opacity-70"
        >
          {pending && <Loader2 className="size-4 animate-spin" />} Send request
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="h-11 rounded-xl px-4 text-neutral-300 hover:bg-white/5"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
