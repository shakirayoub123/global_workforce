'use client';

import { WEEKDAY_LABEL, type Shift } from '@workforce/validators';
import { Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

type Draft = {
  name: string;
  startTime: string;
  endTime: string;
  graceMinutes: string;
  halfDayHours: string;
  weeklyOff: number[];
  isDefault: boolean;
};

const emptyDraft: Draft = {
  name: '',
  startTime: '09:00',
  endTime: '18:00',
  graceMinutes: '10',
  halfDayHours: '4',
  weeklyOff: [7],
  isDefault: false,
};

const toDraft = (s: Shift): Draft => ({
  name: s.name,
  startTime: s.startTime,
  endTime: s.endTime,
  graceMinutes: String(s.graceMinutes),
  halfDayHours: String(s.halfDayMinutes / 60),
  weeklyOff: s.weeklyOff,
  isDefault: s.isDefault,
});

const daysOff = (days: number[]) =>
  days.length === 0 ? 'No weekly off' : `${days.map((d) => WEEKDAY_LABEL[d]).join(', ')} off`;

/** Shifts: list, add, edit, make default, delete. Admins edit; managers read. */
export function ShiftsPanel({
  companyId,
  shifts,
  canEdit,
}: {
  companyId: string;
  shifts: Shift[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<Shift | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const header = { 'x-company-id': companyId };

  async function makeDefault(shift: Shift) {
    setError(null);
    const { error } = await api.PATCH('/api/v1/shifts/{id}', {
      params: { header, path: { id: shift.id } },
      body: { isDefault: true },
    });
    if (error) setError(error.message);
    else router.refresh();
  }

  async function remove(shift: Shift) {
    const moved = shift.workerCount
      ? ` Its ${shift.workerCount} worker(s) will move to the default shift.`
      : '';
    if (!window.confirm(`Delete the ${shift.name} shift?${moved}`)) return;
    setError(null);
    const { error } = await api.DELETE('/api/v1/shifts/{id}', {
      params: { header, path: { id: shift.id } },
    });
    if (error) setError(error.message);
    else router.refresh();
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <CardTitle>Shifts</CardTitle>
          <CardDescription>
            A check-in after the start time plus grace is late. Less work than the half-day mark is
            a half day. Workers without a shift of their own follow the default.
          </CardDescription>
        </div>
        {canEdit && (
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus className="size-4" /> Add shift
          </Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <FormError message={error} />
        <ul className="divide-y rounded-lg border">
          {shifts.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
              <div className="min-w-40 flex-1">
                <div className="flex items-center gap-2 font-medium">
                  {s.name}
                  {s.isDefault && <Badge variant="secondary">Default</Badge>}
                </div>
                <div className="text-sm text-muted-foreground">
                  {s.startTime}–{s.endTime} · {s.graceMinutes} min grace · half day under{' '}
                  {s.halfDayMinutes / 60} h · {daysOff(s.weeklyOff)}
                </div>
              </div>
              <span className="text-sm text-muted-foreground">
                {s.workerCount} worker{s.workerCount === 1 ? '' : 's'}
                {s.isDefault && ' + everyone unassigned'}
              </span>
              {canEdit && (
                <div className="flex gap-1">
                  {!s.isDefault && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void makeDefault(s)}
                      title="Make default"
                    >
                      <Star className="size-4" />
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setEditing(s)} title="Edit">
                    <Pencil className="size-4" />
                  </Button>
                  {!s.isDefault && (
                    <Button size="sm" variant="ghost" onClick={() => void remove(s)} title="Delete">
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
      {editing && (
        <ShiftDialog
          companyId={companyId}
          shift={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}
    </Card>
  );
}

function ShiftDialog({
  companyId,
  shift,
  onClose,
  onSaved,
}: {
  companyId: string;
  shift: Shift | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(shift ? toDraft(shift) : emptyDraft);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const graceMinutes = Number(draft.graceMinutes);
    const halfDayMinutes = Math.round(Number(draft.halfDayHours) * 60);
    if (!Number.isFinite(graceMinutes) || !Number.isFinite(halfDayMinutes)) {
      setError('Enter numbers for grace and half day');
      return;
    }
    const body = {
      name: draft.name,
      startTime: draft.startTime,
      endTime: draft.endTime,
      graceMinutes,
      halfDayMinutes,
      weeklyOff: draft.weeklyOff,
    };
    const header = { 'x-company-id': companyId };
    setPending(true);
    try {
      const { error } = shift
        ? await api.PATCH('/api/v1/shifts/{id}', {
            params: { header, path: { id: shift.id } },
            body: { ...body, ...(draft.isDefault && !shift.isDefault ? { isDefault: true } : {}) },
          })
        : await api.POST('/api/v1/shifts', {
            params: { header },
            body: { ...body, isDefault: draft.isDefault },
          });
      if (error) setError(error.message);
      else onSaved();
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{shift ? `Edit ${shift.name}` : 'Add a shift'}</DialogTitle>
            <DialogDescription>Times are in the company&rsquo;s time zone.</DialogDescription>
          </DialogHeader>
          <FormError message={error} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="shift-name">Name</Label>
            <Input
              id="shift-name"
              required
              minLength={2}
              maxLength={60}
              value={draft.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="e.g. Morning"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="shift-start">Starts</Label>
              <Input
                id="shift-start"
                type="time"
                required
                value={draft.startTime}
                onChange={(e) => set('startTime', e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="shift-end">Ends</Label>
              <Input
                id="shift-end"
                type="time"
                required
                value={draft.endTime}
                onChange={(e) => set('endTime', e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="shift-grace">Grace (minutes)</Label>
              <Input
                id="shift-grace"
                type="number"
                min={0}
                max={240}
                required
                value={draft.graceMinutes}
                onChange={(e) => set('graceMinutes', e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="shift-half">Half day under (hours)</Label>
              <Input
                id="shift-half"
                type="number"
                min={0}
                max={24}
                step={0.5}
                required
                value={draft.halfDayHours}
                onChange={(e) => set('halfDayHours', e.target.value)}
              />
            </div>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">Weekly off</legend>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((d) => {
                const off = draft.weeklyOff.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={off}
                    onClick={() =>
                      set(
                        'weeklyOff',
                        off
                          ? draft.weeklyOff.filter((x) => x !== d)
                          : [...draft.weeklyOff, d].sort(),
                      )
                    }
                    className={cn(
                      'h-8 w-11 rounded-md border text-sm transition',
                      off ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                    )}
                  >
                    {WEEKDAY_LABEL[d]}
                  </button>
                );
              })}
            </div>
          </fieldset>
          {!shift?.isDefault && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.isDefault}
                onChange={(e) => set('isDefault', e.target.checked)}
              />
              Make this the default shift
            </label>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
