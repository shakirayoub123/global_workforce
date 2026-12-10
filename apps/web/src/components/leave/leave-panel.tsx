'use client';

import type { Leave, LeaveBalance, LeaveType } from '@workforce/validators';
import { Check, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { leaveDates, leaveDays } from '@/lib/leave';
import { cn } from '@/lib/utils';

type WorkerOption = { id: string; name: string; employeeCode: string | null };

const STATUS_LABEL: Record<Leave['status'], string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

const STATUS_CLASS: Record<Leave['status'], string> = {
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400',
  approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-400',
  rejected: 'bg-destructive/15 text-destructive',
  cancelled: 'bg-muted text-muted-foreground',
};

const selectClass =
  'h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30';

/** Pending approvals, recording leave, balances and recent decisions for one year. */
export function LeavePanel({
  companyId,
  year,
  canSetQuota,
  pending,
  decided,
  balances,
  types,
  workers,
}: {
  companyId: string;
  year: number;
  canSetQuota: boolean;
  pending: Leave[];
  decided: Leave[];
  balances: LeaveBalance[];
  types: LeaveType[];
  workers: WorkerOption[];
}) {
  const balanceOf = (workerId: string, leaveTypeId: string) =>
    balances.find((b) => b.workerId === workerId && b.leaveTypeId === leaveTypeId);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Waiting for a decision ({pending.length})</CardTitle>
          <CardDescription>
            Approving marks the days as leave. A rejection needs a note for the worker.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pending.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing to decide.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {pending.map((l) => (
                <PendingRow
                  key={l.id}
                  companyId={companyId}
                  leave={l}
                  balance={
                    Number(l.from.slice(0, 4)) === year
                      ? balanceOf(l.workerId, l.leaveTypeId)
                      : undefined
                  }
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <RecordLeaveCard companyId={companyId} types={types} workers={workers} />

      <BalancesCard
        companyId={companyId}
        year={year}
        canSetQuota={canSetQuota}
        balances={balances}
        types={types}
        workers={workers}
      />

      <Card>
        <CardHeader>
          <CardTitle>Decided in {year}</CardTitle>
          <CardDescription>
            Approved leave can still be cancelled; past days go back to normal.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {decided.length === 0 ? (
            <p className="text-sm text-muted-foreground">None yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {decided.map((l) => (
                <DecidedRow key={l.id} companyId={companyId} leave={l} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Who({ leave: l }: { leave: Leave }) {
  return (
    <p className="font-medium">
      {l.workerName}{' '}
      <span className="font-mono text-xs text-muted-foreground">{l.employeeCode}</span>
    </p>
  );
}

function PendingRow({
  companyId,
  leave: l,
  balance,
}: {
  companyId: string;
  leave: Leave;
  balance?: LeaveBalance;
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
      const { error } = await api.POST('/api/v1/leaves/{id}/decision', {
        params: { header: { 'x-company-id': companyId }, path: { id: l.id } },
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
        <div className="min-w-48 flex-1">
          <Who leave={l} />
          <p>
            {l.leaveTypeName} · {leaveDates(l)} · {leaveDays(l.days)}
          </p>
          <p className="text-muted-foreground">“{l.reason}”</p>
          {balance && balance.available !== null && (
            <p className="text-xs text-muted-foreground">
              {/* `available` already holds back this pending request. */}
              {leaveDays(balance.available)} of {leaveDays(balance.quota ?? 0)} left after this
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
          className="flex flex-wrap items-end gap-2"
        >
          <div className="flex min-w-56 flex-1 flex-col gap-2">
            <Label htmlFor={`note-${l.id}`}>Why? The worker sees this.</Label>
            <Input
              id={`note-${l.id}`}
              required
              minLength={3}
              maxLength={500}
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Two others are already off that week"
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

function DecidedRow({ companyId, leave: l }: { companyId: string; leave: Leave }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    if (!window.confirm(`Cancel ${l.workerName}'s ${l.leaveTypeName} (${leaveDates(l)})?`)) return;
    setBusy(true);
    setError(null);
    const { error } = await api.POST('/api/v1/leaves/{id}/cancel', {
      params: { header: { 'x-company-id': companyId }, path: { id: l.id } },
    });
    setBusy(false);
    if (error) setError(error.message);
    else router.refresh();
  }

  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-1 p-3 text-sm">
      <div className="min-w-48 flex-1">
        <Who leave={l} />
        <p className="text-muted-foreground">
          {l.leaveTypeName} · {leaveDates(l)} · {leaveDays(l.days)} — {l.reason}
        </p>
        {l.decisionNote && <p>Note: “{l.decisionNote}”</p>}
        <p className="text-xs text-muted-foreground">
          {l.byStaff
            ? `Recorded by ${l.requestedByName}`
            : l.decidedByName
              ? `${STATUS_LABEL[l.status]} by ${l.decidedByName}`
              : `Cancelled by ${l.workerName}`}
        </p>
        <FormError message={error} />
      </div>
      <span className={cn('rounded-full px-2 py-0.5 text-xs', STATUS_CLASS[l.status])}>
        {STATUS_LABEL[l.status]}
      </span>
      {l.status === 'approved' && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void cancel()}>
          Cancel leave
        </Button>
      )}
    </li>
  );
}

function RecordLeaveCard({
  companyId,
  types,
  workers,
}: {
  companyId: string;
  types: LeaveType[];
  workers: WorkerOption[];
}) {
  const router = useRouter();
  const [workerId, setWorkerId] = useState('');
  const [leaveTypeId, setLeaveTypeId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [halfDay, setHalfDay] = useState(false);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setDone(null);
    setPending(true);
    try {
      const { data, error } = await api.POST('/api/v1/leaves', {
        params: { header: { 'x-company-id': companyId } },
        body: { workerId, leaveTypeId, from, to: halfDay ? from : to, halfDay, reason },
      });
      if (error) {
        setError(error.message);
      } else {
        setDone(
          `Recorded ${leaveDays(data.days)} of ${data.leaveTypeName} for ${data.workerName}.`,
        );
        setFrom('');
        setTo('');
        setHalfDay(false);
        setReason('');
        router.refresh();
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Record leave</CardTitle>
        <CardDescription>
          For a worker who told you in person or by phone. It is approved at once and counted from
          their balance.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="rl-worker">Worker</Label>
              <select
                id="rl-worker"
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
              <Label htmlFor="rl-type">Leave type</Label>
              <select
                id="rl-type"
                required
                value={leaveTypeId}
                onChange={(e) => setLeaveTypeId(e.target.value)}
                className={selectClass}
              >
                <option value="" disabled>
                  Choose a type
                </option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="rl-from">From</Label>
              <Input
                id="rl-from"
                type="date"
                required
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  if (!to || to < e.target.value) setTo(e.target.value);
                }}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="rl-to">To</Label>
              <Input
                id="rl-to"
                type="date"
                required={!halfDay}
                disabled={halfDay}
                min={from}
                value={halfDay ? from : to}
                onChange={(e) => setTo(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="rl-reason">Reason</Label>
              <Input
                id="rl-reason"
                required
                minLength={3}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Called in sick"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={halfDay}
              onChange={(e) => setHalfDay(e.target.checked)}
              className="size-4"
            />
            Half a day
          </label>
          <FormError message={error} />
          {done && <p className="text-sm text-emerald-700 dark:text-emerald-400">{done}</p>}
          <div>
            <Button type="submit" disabled={pending || workers.length === 0}>
              {pending ? 'Saving…' : 'Record leave'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function BalancesCard({
  companyId,
  year,
  canSetQuota,
  balances,
  types,
  workers,
}: {
  companyId: string;
  year: number;
  canSetQuota: boolean;
  balances: LeaveBalance[];
  types: LeaveType[];
  workers: WorkerOption[];
}) {
  const router = useRouter();
  const [workerId, setWorkerId] = useState('');
  const [leaveTypeId, setLeaveTypeId] = useState('');
  const [days, setDays] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rows = workers.map((w) => ({
    worker: w,
    cells: types.map((t) => balances.find((b) => b.workerId === w.id && b.leaveTypeId === t.id)),
  }));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const { error } = await api.PUT('/api/v1/leave-balances', {
        params: { header: { 'x-company-id': companyId } },
        body: { workerId, leaveTypeId, year, days: Number(days) },
      });
      if (error) {
        setError(error.message);
      } else {
        setDays('');
        router.refresh();
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Balances in {year}</CardTitle>
        <CardDescription>
          Days left of each worker&rsquo;s quota; pending requests are already held back. A star
          marks a quota set for that worker.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {rows.length === 0 || types.length === 0 ? (
          <p className="text-sm text-muted-foreground">No workers or leave types yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/40">
                  <th className="p-2 text-left font-medium">Worker</th>
                  {types.map((t) => (
                    <th key={t.id} className="p-2 text-right font-medium" title={t.name}>
                      {t.code}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ worker, cells }) => (
                  <tr key={worker.id} className="border-b last:border-0">
                    <td className="p-2">
                      <span className="font-medium">{worker.name}</span>{' '}
                      <span className="font-mono text-xs text-muted-foreground">
                        {worker.employeeCode}
                      </span>
                    </td>
                    {cells.map((b, i) => (
                      <td
                        key={types[i]!.id}
                        className="p-2 text-right tabular-nums"
                        title={
                          b
                            ? `Used ${b.used}, pending ${b.pending}` +
                              (b.quota === null ? ', no limit' : ` of ${b.quota}`)
                            : undefined
                        }
                      >
                        {!b ? (
                          '—'
                        ) : b.quota === null ? (
                          <span className="text-muted-foreground">{b.used} used</span>
                        ) : (
                          <>
                            <span className={cn(b.available! < 0 && 'text-destructive')}>
                              {b.available}
                            </span>
                            <span className="text-muted-foreground"> / {b.quota}</span>
                            {b.adjusted && <span title="Set for this worker"> ★</span>}
                          </>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {canSetQuota && rows.length > 0 && (
          <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
            <div className="flex min-w-48 flex-1 flex-col gap-2">
              <Label htmlFor="q-worker">Set a quota for</Label>
              <select
                id="q-worker"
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
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-40 flex-col gap-2">
              <Label htmlFor="q-type">Leave type</Label>
              <select
                id="q-type"
                required
                value={leaveTypeId}
                onChange={(e) => setLeaveTypeId(e.target.value)}
                className={selectClass}
              >
                <option value="" disabled>
                  Choose a type
                </option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex w-28 flex-col gap-2">
              <Label htmlFor="q-days">Days in {year}</Label>
              <Input
                id="q-days"
                type="number"
                required
                min={0}
                max={366}
                step={0.5}
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={pending}>
              {pending ? 'Saving…' : 'Set quota'}
            </Button>
            <FormError message={error} />
          </form>
        )}
      </CardContent>
    </Card>
  );
}
