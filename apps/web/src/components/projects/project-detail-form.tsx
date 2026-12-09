'use client';

import {
  PROJECT_STATUS_LABEL,
  type Project,
  type ProjectStatus,
  type ProjectType,
} from '@workforce/validators';
import { Check } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const STATUS: ProjectStatus[] = ['planned', 'active', 'on_hold', 'completed', 'cancelled'];

type Draft = {
  name: string;
  code: string;
  description: string;
  color: string;
  type: ProjectType;
  status: ProjectStatus;
  startDate: string;
  endDate: string;
};

function toDraft(p: Project): Draft {
  return {
    name: p.name,
    code: p.code ?? '',
    description: p.description ?? '',
    color: p.color ?? '',
    type: p.type,
    status: p.status,
    startDate: p.startDate ?? '',
    endDate: p.endDate ?? '',
  };
}

export function ProjectDetailForm({
  project,
  companyId,
  canEdit,
}: {
  project: Project;
  companyId: string;
  canEdit: boolean;
}) {
  const [current, setCurrent] = useState(project);
  const [draft, setDraft] = useState<Draft>(() => toDraft(project));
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
    if (!canEdit || !dirty) return;
    setError(null);
    if (draft.startDate && draft.endDate && draft.startDate > draft.endDate) {
      setError('End date cannot be before start date.');
      return;
    }

    setPending(true);
    try {
      const { data, error } = await api.PATCH('/api/v1/projects/{id}', {
        params: { header: { 'x-company-id': companyId }, path: { id: current.id } },
        body: {
          name: draft.name.trim(),
          code: draft.code.trim() || null,
          description: draft.description.trim() || null,
          color: draft.color.trim() || null,
          type: draft.type,
          status: draft.status,
          startDate: draft.startDate || null,
          endDate: draft.endDate || null,
        },
      });
      if (data) {
        setCurrent(data);
        setDraft(toDraft(data));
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
      {error && <FormError message={error} />}

      <section className="grid gap-4 md:grid-cols-[2fr_1fr_auto]">
        <Field label="Name" htmlFor="name">
          <Input
            id="name"
            required
            minLength={2}
            maxLength={100}
            disabled={!canEdit}
            value={draft.name}
            onChange={(e) => set('name', e.target.value)}
          />
        </Field>
        <Field label="Code" htmlFor="code">
          <Input
            id="code"
            maxLength={20}
            pattern="[A-Za-z0-9][A-Za-z0-9\-]{0,19}"
            title="1–20 letters, digits or dashes"
            disabled={!canEdit}
            value={draft.code}
            onChange={(e) => set('code', e.target.value.toUpperCase())}
            className="font-mono"
          />
        </Field>
        <Field label="Colour" htmlFor="color">
          <div className="flex h-9 items-center gap-2 rounded-md border px-2">
            <label className="relative inline-flex size-7 items-center justify-center rounded-full ring-1 ring-border">
              <span
                aria-hidden
                className="size-5 rounded-full"
                style={{ backgroundColor: draft.color || '#cbd5e1' }}
              />
              <input
                id="color"
                type="color"
                disabled={!canEdit}
                value={draft.color || '#cbd5e1'}
                onChange={(e) => set('color', e.target.value.toUpperCase())}
                className="absolute inset-0 cursor-pointer opacity-0"
                aria-label="Project colour"
              />
            </label>
            <span className="font-mono text-xs uppercase text-muted-foreground">
              {draft.color || 'None'}
            </span>
            {canEdit && draft.color && (
              <button
                type="button"
                onClick={() => set('color', '')}
                className="ml-auto text-xs text-muted-foreground hover:text-foreground"
              >
                Clear
              </button>
            )}
          </div>
        </Field>
        <Field label="Description" htmlFor="description" className="md:col-span-3">
          <textarea
            id="description"
            maxLength={2000}
            rows={3}
            disabled={!canEdit}
            className="w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
            value={draft.description}
            onChange={(e) => set('description', e.target.value)}
          />
        </Field>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <Field label="Attendance type" htmlFor="type">
          <Segmented
            value={draft.type}
            onChange={(v) => set('type', v)}
            disabled={!canEdit}
            options={[
              { value: 'regular', label: 'Regular' },
              { value: 'gps', label: 'GPS' },
            ]}
          />
        </Field>
        <Field label="Status" htmlFor="status">
          <Segmented
            value={draft.status}
            onChange={(v) => set('status', v)}
            disabled={!canEdit}
            options={STATUS.map((s) => ({ value: s, label: PROJECT_STATUS_LABEL[s] }))}
          />
        </Field>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <Field label="Start date" htmlFor="startDate">
          <Input
            id="startDate"
            type="date"
            disabled={!canEdit}
            value={draft.startDate}
            onChange={(e) => set('startDate', e.target.value)}
          />
        </Field>
        <Field label="End date" htmlFor="endDate">
          <Input
            id="endDate"
            type="date"
            disabled={!canEdit}
            value={draft.endDate}
            onChange={(e) => set('endDate', e.target.value)}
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
    <div className={cn('flex flex-col gap-2', className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
  disabled,
}: {
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string }[];
  disabled?: boolean;
}) {
  return (
    <div
      className={cn(
        'inline-flex h-11 w-full overflow-hidden rounded-md border bg-muted p-1',
        disabled && 'opacity-60',
      )}
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => !disabled && onChange(opt.value)}
          disabled={disabled}
          className={cn(
            'flex-1 rounded-sm px-3 text-sm font-medium transition',
            value === opt.value
              ? 'bg-background text-foreground shadow'
              : 'text-muted-foreground hover:text-foreground',
            disabled && 'cursor-not-allowed',
          )}
          aria-pressed={value === opt.value}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
