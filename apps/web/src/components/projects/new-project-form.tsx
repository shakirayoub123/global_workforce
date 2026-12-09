'use client';

import { PROJECT_STATUS_LABEL, type ProjectStatus, type ProjectType } from '@workforce/validators';
import {
  ArrowLeft,
  CalendarRange,
  FileText,
  Info,
  MapPin,
  Palette,
  Timer,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const STATUS: ProjectStatus[] = ['planned', 'active', 'on_hold', 'completed', 'cancelled'];

/** Picker swatches, plus free-form hex entry. */
const COLOR_SWATCHES = [
  '#63A112', // green
  '#2563EB', // blue
  '#9333EA', // purple
  '#D97706', // amber
  '#DC2626', // red
  '#0EA5E9', // sky
  '#64748B', // slate
];

export function NewProjectForm({ companyId }: { companyId: string }) {
  const router = useRouter();

  const [quickAdd, setQuickAdd] = useState(false);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [color, setColor] = useState<string>(COLOR_SWATCHES[0]!);
  const [description, setDescription] = useState('');
  const [type, setType] = useState<ProjectType>('regular');
  const [status, setStatus] = useState<ProjectStatus>('active');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Enter a project name.');
      return;
    }
    if (!quickAdd && startDate && endDate && startDate > endDate) {
      setError('End date cannot be before start date.');
      return;
    }

    setPending(true);
    try {
      const { data, error } = await api.POST('/api/v1/projects', {
        params: { header: { 'x-company-id': companyId } },
        body: {
          name: name.trim(),
          ...(code.trim() ? { code: code.trim() } : {}),
          ...(color ? { color } : {}),
          ...(!quickAdd && description.trim() ? { description: description.trim() } : {}),
          type,
          status,
          ...(!quickAdd && startDate ? { startDate } : {}),
          ...(!quickAdd && endDate ? { endDate } : {}),
        },
      });
      if (data) {
        router.push(`/projects/${data.id}`);
        return;
      }
      setError(error?.message ?? 'Could not create the project. Please try again.');
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col gap-2">
        <Link
          href="/projects"
          className="-ml-2 inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Back to projects
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Add project</h1>
        <p className="text-sm text-muted-foreground">
          GPS attendance needs a site fence — add that from the project page after save (S2.3b).
        </p>
      </div>

      <form onSubmit={onSubmit} className="flex flex-col gap-6">
        {/* Quick add strip */}
        <div className="flex items-center gap-3 rounded-2xl border bg-muted/40 px-4 py-3 sm:px-5 sm:py-4">
          <ToggleSwitch checked={quickAdd} onChange={setQuickAdd} ariaLabel="Show quick add" />
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-semibold">Show quick add</span>
            <Info
              className="size-3.5 text-muted-foreground"
              aria-label="Fast path — only the required fields; fill in the rest from the project page."
            />
          </div>
          {quickAdd && (
            <span className="ml-auto text-xs text-muted-foreground">
              Name, type and status only
            </span>
          )}
        </div>

        {/* Project details */}
        <FormSection
          title="Project details"
          icon={FileText}
          description="How this project appears in lists and reports."
        >
          <div className="grid gap-4 md:grid-cols-[2fr_1fr_auto]">
            <Field label="Project title" required>
              <Input
                autoFocus
                required
                minLength={2}
                maxLength={100}
                placeholder="Descriptive title for your project"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="Code" hint="Optional, 1–20 letters or digits">
              <Input
                maxLength={20}
                pattern="[A-Za-z0-9][A-Za-z0-9\-]{0,19}"
                title="1–20 letters, digits or dashes"
                placeholder="e.g. BT-07"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="font-mono"
              />
            </Field>
            <Field label="Project colour">
              <ColorPicker value={color} onChange={setColor} />
            </Field>
            {!quickAdd && (
              <Field
                label="Internal description for managers"
                hint="Not shown to workers."
                className="md:col-span-3"
              >
                <textarea
                  maxLength={2000}
                  rows={3}
                  className="w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="Write a description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </Field>
            )}
          </div>
        </FormSection>

        {/* Attendance */}
        <FormSection
          title="Worker hour registration method"
          icon={MapPin}
          description="Pick GPS when workers will check in at a site fence (S2.3b)."
        >
          <Segmented
            value={type}
            onChange={setType}
            options={[
              { value: 'regular', label: 'Regular' },
              { value: 'gps', label: 'GPS check in / out' },
            ]}
          />
        </FormSection>

        {/* Status */}
        <FormSection
          title="Status"
          icon={Timer}
          description="Where this project is in its lifecycle."
        >
          <Segmented
            value={status}
            onChange={setStatus}
            options={STATUS.map((s) => ({ value: s, label: PROJECT_STATUS_LABEL[s] }))}
          />
        </FormSection>

        {/* Dates */}
        {!quickAdd && (
          <FormSection
            title="Dates"
            icon={CalendarRange}
            description="Optional. Use them for scheduling and reports."
          >
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Project start date">
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </Field>
              <Field label="Project end date">
                <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </Field>
            </div>
          </FormSection>
        )}

        {error && <FormError message={error} />}

        {/* Sticky bottom actions */}
        <div className="sticky bottom-0 -mx-4 flex flex-col-reverse gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:flex-row sm:items-center sm:justify-end sm:gap-3 sm:rounded-2xl sm:border sm:px-5 sm:py-4">
          <Button type="button" variant="outline" onClick={() => router.push('/projects')}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending} className="sm:min-w-44">
            {pending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </form>
    </div>
  );
}

/* ---------- building blocks ---------- */

/** Every project-form section uses the same amber icon chip, matching the admin look. */
function FormSection({
  title,
  icon: Icon,
  description,
  children,
}: {
  title: string;
  icon: LucideIcon;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border bg-card p-4 sm:p-6">
      <div className="mb-5 flex items-center gap-3">
        <div className="grid size-9 place-items-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
          <Icon className="size-5" />
        </div>
        <div>
          <h2 className="text-base font-semibold leading-tight">{title}</h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function Field({
  label,
  required,
  hint,
  className,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
        {required && <span className="ml-0.5 text-destructive">*</span>}
      </Label>
      <div className="[&_input]:h-11" id={id}>
        {children}
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div className="inline-flex h-11 w-full overflow-hidden rounded-md border bg-muted p-1">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={cn(
            'flex-1 rounded-sm px-3 text-sm font-medium transition',
            value === opt.value
              ? 'bg-background text-foreground shadow'
              : 'text-muted-foreground hover:text-foreground',
          )}
          aria-pressed={value === opt.value}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function ToggleSwitch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition',
        checked ? 'border-primary/40 bg-primary' : 'border-input bg-muted hover:bg-muted/70',
      )}
    >
      <span
        className={cn(
          'inline-block size-5 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-6' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}

function ColorPicker({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  return (
    <div className="flex h-11 items-center gap-2 rounded-md border bg-transparent px-2">
      <label className="relative inline-flex size-7 cursor-pointer items-center justify-center rounded-full ring-1 ring-border">
        <span aria-hidden className="size-5 rounded-full" style={{ backgroundColor: value }} />
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="absolute inset-0 cursor-pointer opacity-0"
          aria-label="Pick a project colour"
        />
      </label>
      <span className="flex-1 font-mono text-xs uppercase text-muted-foreground">{value}</span>
      <Palette className="size-4 text-muted-foreground" />
      <div className="hidden items-center gap-1 sm:flex">
        {COLOR_SWATCHES.map((hex) => (
          <button
            key={hex}
            type="button"
            onClick={() => onChange(hex)}
            aria-label={`Set colour to ${hex}`}
            className={cn(
              'size-5 rounded-full ring-1 ring-border transition hover:scale-110',
              hex === value && 'ring-2 ring-foreground',
            )}
            style={{ backgroundColor: hex }}
          />
        ))}
      </div>
    </div>
  );
}
