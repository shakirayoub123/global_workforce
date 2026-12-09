'use client';

import { DAY_STATUS_LABEL, type Regularization } from '@workforce/validators';
import { Check, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

type WorkerOption = { id: string; name: string; employeeCode: string | null };

const STATUS_LABEL: Record<Regularization['status'], string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Withdrawn',
};

const STATUS_CLASS: Record<Regularization['status'], string> = {
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400',
  approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-400',
  rejected: 'bg-destructive/15 text-destructive',
  cancelled: 'bg-muted text-muted-foreground',
};

const selectClass =
  'h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30';

const dateLabel = (date: string) =>
  new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC', // a calendar date, not an instant
  }).format(new Date(`${date}T00:00:00Z`));

/** Pending fix requests, recent decisions and a form to fix a worker's day directly. */
export function RequestsPanel({
  companyId,
  timezone,
  today,
  requests,
  workers,
}: {
  companyId: string;
  timezone: string;
  today: string;
  requests: Regularization[];
  workers: WorkerOption[];
}) {
  const pending = requests.filter((r) => r.status === 'pending');
  const decided = requests.filter((r) => r.status !== 'pending').slice(0, 30);
  const time = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat('en-IN', {
          hour: 'numeric',
          minute: '2-digit',
          timeZone: timezone,
        }).format(new Date(iso))
      : null;
  const times = (r: Regularization) =>
    [r.checkInAt && `In ${time(r.checkInAt)}`, r.checkOutAt && `Out ${time(r.checkOutAt)}`]
      .filter(Boolean)
      .join(' · ');

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Waiting for a decision ({pending.length})</CardTitle>
          <CardDescription>
            Approving replaces the day&rsquo;s times and works the day out again. A rejection needs
            a note for the worker.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pending.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing to decide.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {pending.map((r) => (
                <PendingRow key={r.id} companyId={companyId} request={r} times={times(r)} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <FixDayCard companyId={companyId} today={today} workers={workers} />

      <Card>
        <CardHeader>
          <CardTitle>Recent decisions</CardTitle>
        </CardHeader>
        <CardContent>
          {decided.length === 0 ? (
            <p className="text-sm text-muted-foreground">None yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {decided.map((r) => (
                <li key={r.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 p-3 text-sm">
                  <span className="w-24 text-muted-foreground tabular-nums">
                    {dateLabel(r.date)}
                  </span>
                  <div className="min-w-48 flex-1">
                    <p className="font-medium">
                      {r.workerName}{' '}
                      <span className="font-mono text-xs text-muted-foreground">
                        {r.employeeCode}
                      </span>
                    </p>
                    <p className="text-muted-foreground">
                      {times(r)} — {r.reason}
                    </p>
                    {r.decisionNote && <p>Note: “{r.decisionNote}”</p>}
                    <p className="text-xs text-muted-foreground">
                      {r.byStaff
                        ? `Fixed directly by ${r.requestedByName}`
                        : r.decidedByName
                          ? `${STATUS_LABEL[r.status]} by ${r.decidedByName}`
                          : `Withdrawn by ${r.workerName}`}
                      {r.dayStatus && ` · day is now ${DAY_STATUS_LABEL[r.dayStatus]}`}
                    </p>
                  </div>
                  <span className={cn('rounded-full px-2 py-0.5 text-xs', STATUS_CLASS[r.status])}>
                    {STATUS_LABEL[r.status]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function PendingRow({
  companyId,
  request: r,
  times,
}: {
  companyId: string;
  request: Regularization;
  times: string;
}) {
  const router = useRouter();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: 'approve' | 'reject') {
    setError(null);
    setBusy(true);
    try {
      const { error } = await api.POST('/api/v1/regularizations/{id}/decision', {
        params: { header: { 'x-company-id': companyId }, path: { id: r.id } },
        body: decision === 'reject' ? { decision, note } : { decision },
      });
      if (error) setError(error.message);
      else router.refresh();
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-3 p-3 text-sm">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
        <span className="w-24 text-muted-foreground tabular-nums">{dateLabel(r.date)}</span>
        <div className="min-w-48 flex-1">
          <p className="font-medium">
            {r.workerName}{' '}
            <span className="font-mono text-xs text-muted-foreground">{r.employeeCode}</span>
          </p>
          <p>{times}</p>
          <p className="text-muted-foreground">“{r.reason}”</p>
          {r.dayStatus && (
            <p className="text-xs text-muted-foreground">
              Recorded as {DAY_STATUS_LABEL[r.dayStatus]}
            </p>
          )}
        </div>
        {!rejecting && (
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => void decide('approve')}>
              <Check className="size-4" /> Approve
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setRejecting(true)}>
              <X className="size-4" /> Reject
            </Button>
          </div>
        )}
      </div>
      {rejecting && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void decide('reject');
          }}
          className="flex flex-wrap items-end gap-2 sm:pl-28"
        >
          <div className="flex min-w-56 flex-1 flex-col gap-2">
            <Label htmlFor={`note-${r.id}`}>Why? The worker sees this.</Label>
            <Input
              id={`note-${r.id}`}
              required
              minLength={3}
              maxLength={500}
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. The site log shows you left at 4 pm"
            />
          </div>
          <Button type="submit" size="sm" variant="destructive" disabled={busy}>
            Reject
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setRejecting(false)}>
            Cancel
          </Button>
        </form>
      )}
      <FormError message={error} />
    </li>
  );
}

function FixDayCard({
  companyId,
  today,
  workers,
}: {
  companyId: string;
  today: string;
  workers: WorkerOption[];
}) {
  const router = useRouter();
  const [workerId, setWorkerId] = useState('');
  const [date, setDate] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setDone(null);
    if (!checkIn && !checkOut) {
      setError('Give the check-in time, the check-out time, or both.');
      return;
    }
    setPending(true);
    try {
      const { data, error } = await api.POST('/api/v1/regularizations', {
        params: { header: { 'x-company-id': companyId } },
        body: {
          workerId,
          date,
          reason,
          ...(checkIn ? { checkIn } : {}),
          ...(checkOut ? { checkOut } : {}),
        },
      });
      if (error) {
        setError(error.message);
      } else {
        setDone(
          `Fixed ${data.workerName}'s ${dateLabel(data.date)}` +
            (data.dayStatus ? ` — now ${DAY_STATUS_LABEL[data.dayStatus]}.` : '.'),
        );
        setCheckIn('');
        setCheckOut('');
        setReason('');
        router.refresh();
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(false);
    }
  }

  // The latest day that can be fixed is yesterday.
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Fix a day</CardTitle>
        <CardDescription>
          Enter the right times for a worker&rsquo;s past day. It is approved at once and the worker
          sees who fixed it. Leave a time empty to keep what was recorded.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="fix-worker">Worker</Label>
              <select
                id="fix-worker"
                required
                value={workerId}
                onChange={(e) => setWorkerId(e.target.value)}
                className={selectClass}
              >
                <option value="" disabled>
                  Choose a worker
                </option>
                {workers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                    {w.employeeCode ? ` (${w.employeeCode})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="fix-date">Date</Label>
              <Input
                id="fix-date"
                type="date"
                required
                max={yesterday}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="fix-in">Check-in</Label>
              <Input
                id="fix-in"
                type="time"
                value={checkIn}
                onChange={(e) => setCheckIn(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="fix-out">Check-out</Label>
              <Input
                id="fix-out"
                type="time"
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="fix-reason">Reason</Label>
              <Input
                id="fix-reason"
                required
                minLength={5}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Site register shows 9:00 – 18:00"
              />
            </div>
          </div>
          <FormError message={error} />
          {done && <p className="text-sm text-emerald-700 dark:text-emerald-400">{done}</p>}
          <div>
            <Button type="submit" disabled={pending || workers.length === 0}>
              {pending ? 'Saving…' : 'Fix day'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
