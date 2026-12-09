'use client';

import type { Shift, Worker, WorkerPayType } from '@workforce/validators';
import { Check } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { paiseToRupeesInput, payTypeLabel, rupeesToPaise } from '@/lib/money';

const PAY_TYPES: WorkerPayType[] = ['daily', 'monthly'];

const shiftLabel = (s: Shift) => `${s.name}, ${s.startTime}–${s.endTime}`;

type Draft = {
  phone: string;
  dateOfBirth: string;
  address: string;
  payType: WorkerPayType;
  rateRupees: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  /** '' = the company's default shift. */
  shiftId: string;
};

function toDraft(worker: Worker): Draft {
  return {
    phone: worker.profile.phone ?? '',
    dateOfBirth: worker.profile.dateOfBirth ?? '',
    address: worker.profile.address ?? '',
    payType: worker.profile.payType,
    rateRupees: paiseToRupeesInput(worker.profile.rateMinor),
    emergencyContactName: worker.profile.emergencyContactName ?? '',
    emergencyContactPhone: worker.profile.emergencyContactPhone ?? '',
    shiftId: worker.profile.shiftId ?? '',
  };
}

const selectClass =
  'flex h-9 w-full rounded-md border bg-transparent px-3 py-1 text-sm shadow-xs transition-colors file:text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';

/** Admin edits one worker's profile. Everything is read-only for managers. */
export function WorkerProfileForm({
  worker,
  companyId,
  canEdit,
  shifts,
}: {
  worker: Worker;
  companyId: string;
  canEdit: boolean;
  shifts: Shift[];
}) {
  const defaultShift = shifts.find((s) => s.isDefault);
  const [current, setCurrent] = useState(worker);
  const [draft, setDraft] = useState<Draft>(() => toDraft(worker));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const dirty = useMemo(() => {
    const canonical = toDraft(current);
    return (Object.keys(canonical) as (keyof Draft)[]).some((k) => canonical[k] !== draft[k]);
  }, [current, draft]);

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    setSaved(false);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit) return;
    setError(null);
    let rateMinor: string;
    try {
      rateMinor = rupeesToPaise(draft.rateRupees || '0');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enter a valid rate');
      return;
    }
    setPending(true);
    try {
      const { data, error } = await api.PUT('/api/v1/workers/{id}/profile', {
        params: { header: { 'x-company-id': companyId }, path: { id: current.id } },
        body: {
          phone: draft.phone.trim() || null,
          dateOfBirth: draft.dateOfBirth || null,
          address: draft.address.trim() || null,
          payType: draft.payType,
          rateMinor,
          emergencyContactName: draft.emergencyContactName.trim() || null,
          emergencyContactPhone: draft.emergencyContactPhone.trim() || null,
          shiftId: draft.shiftId || null,
        },
      });
      if (data) {
        const narrowed = data as unknown as Worker;
        setCurrent(narrowed);
        setDraft(toDraft(narrowed));
        setSaved(true);
      } else {
        setError(error?.message ?? 'Could not save. Please try again.');
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      <FormError message={error} />

      <section className="grid gap-4 md:grid-cols-2">
        <Field label="Phone" htmlFor="phone">
          <Input
            id="phone"
            type="tel"
            disabled={!canEdit}
            value={draft.phone}
            onChange={(e) => set('phone', e.target.value)}
            placeholder="+91 98765 43210"
          />
        </Field>
        <Field label="Date of birth" htmlFor="dob">
          <Input
            id="dob"
            type="date"
            disabled={!canEdit}
            value={draft.dateOfBirth}
            onChange={(e) => set('dateOfBirth', e.target.value)}
          />
        </Field>
        <Field label="Address" htmlFor="address" className="md:col-span-2">
          <Input
            id="address"
            disabled={!canEdit}
            value={draft.address}
            onChange={(e) => set('address', e.target.value)}
            placeholder="House, street, city"
            maxLength={500}
          />
        </Field>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <Field label="Pay type" htmlFor="payType">
          <select
            id="payType"
            disabled={!canEdit}
            value={draft.payType}
            onChange={(e) => set('payType', e.target.value as WorkerPayType)}
            className={selectClass}
          >
            {PAY_TYPES.map((t) => (
              <option key={t} value={t}>
                {payTypeLabel(t)}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label={draft.payType === 'daily' ? 'Rate per day (₹)' : 'Monthly salary (₹)'}
          htmlFor="rate"
        >
          <Input
            id="rate"
            inputMode="decimal"
            pattern="[0-9]+(?:\.[0-9]{1,2})?"
            disabled={!canEdit}
            value={draft.rateRupees}
            onChange={(e) => set('rateRupees', e.target.value.replace(/[^\d.]/g, ''))}
            placeholder="e.g. 750 or 25000"
          />
        </Field>
        <Field label="Shift" htmlFor="shift">
          <select
            id="shift"
            disabled={!canEdit}
            value={draft.shiftId}
            onChange={(e) => set('shiftId', e.target.value)}
            className={selectClass}
          >
            <option value="">
              Company default{defaultShift ? ` (${shiftLabel(defaultShift)})` : ''}
            </option>
            {shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {shiftLabel(s)}
              </option>
            ))}
          </select>
        </Field>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <Field label="Emergency contact (name)" htmlFor="ecName">
          <Input
            id="ecName"
            disabled={!canEdit}
            value={draft.emergencyContactName}
            onChange={(e) => set('emergencyContactName', e.target.value)}
            maxLength={100}
          />
        </Field>
        <Field label="Emergency contact (phone)" htmlFor="ecPhone">
          <Input
            id="ecPhone"
            type="tel"
            disabled={!canEdit}
            value={draft.emergencyContactPhone}
            onChange={(e) => set('emergencyContactPhone', e.target.value)}
            placeholder="+91 98765 43210"
          />
        </Field>
      </section>

      {canEdit && (
        <div className="flex items-center justify-end gap-3">
          {saved && !dirty && (
            <span className="inline-flex items-center gap-1 text-sm text-emerald-600 dark:text-emerald-400">
              <Check className="size-4" /> Saved
            </span>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={pending || !dirty}
            onClick={() => {
              setDraft(toDraft(current));
              setSaved(false);
            }}
          >
            Reset
          </Button>
          <Button type="submit" disabled={pending || !dirty}>
            {pending ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      )}
    </form>
  );
}

function Field({
  label,
  htmlFor,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`flex flex-col gap-2 ${className ?? ''}`}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}
