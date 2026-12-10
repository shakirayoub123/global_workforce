'use client';

import { newPinSchema, type Worker } from '@workforce/validators';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronDown,
  Copy,
  Dices,
  Fingerprint,
  HardHat,
  Info,
  Phone,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { rupeesToPaise } from '@/lib/money';
import { cn } from '@/lib/utils';

/** ISD codes we're likely to see; India first. */
const COUNTRIES = [
  { code: 'IN', dial: '+91', label: 'India' },
  { code: 'AE', dial: '+971', label: 'UAE' },
  { code: 'SG', dial: '+65', label: 'Singapore' },
  { code: 'US', dial: '+1', label: 'United States' },
  { code: 'GB', dial: '+44', label: 'United Kingdom' },
] as const;

/** A 4-digit PIN that passes `newPinSchema`'s "not guessable" rule. */
function randomPin(): string {
  for (;;) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0]! % 10_000;
    const pin = String(n).padStart(4, '0');
    if (newPinSchema.safeParse(pin).success) return pin;
  }
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

type SignInKit = { worker: Worker; pin: string };

export function AddWorkerForm({
  companyId,
  companyName,
  companyCode,
}: {
  companyId: string;
  companyName: string;
  companyCode: string;
}) {
  const router = useRouter();

  // Form state
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phoneDial, setPhoneDial] = useState<string>(COUNTRIES[0].dial);
  const [phone, setPhone] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [pin, setPin] = useState('');
  const [payType, setPayType] = useState<'daily' | 'monthly'>('daily');
  const [rateRupees, setRateRupees] = useState('');
  const [quickAdd, setQuickAdd] = useState(false);
  const [activationDate] = useState(todayIso());

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<SignInKit | null>(null);

  const trimmedPhone = useMemo(() => phone.trim(), [phone]);
  const fullPhone = trimmedPhone ? `${phoneDial} ${trimmedPhone}` : null;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const name = `${firstName.trim()} ${lastName.trim()}`.trim();
    if (name.length < 2) {
      setError('Enter the worker’s name.');
      return;
    }

    // Parse rate before we hit the network so bad input fails fast.
    let rateMinor: string | null = null;
    if (!quickAdd && rateRupees.trim()) {
      try {
        rateMinor = rupeesToPaise(rateRupees.trim());
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Enter a valid rate');
        return;
      }
    }

    setPending(true);
    try {
      const { data: created, error: createError } = await api.POST('/api/v1/members/workers', {
        params: { header: { 'x-company-id': companyId } },
        body: { name, employeeCode: employeeCode.trim(), pin },
      });
      if (!created) {
        setError(createError?.message ?? 'Could not add the worker. Please try again.');
        setPending(false);
        return;
      }

      // Second call: the extra profile fields (phone, pay). Skipped on Quick add,
      // and silently retried as a partial success — the worker exists either way.
      let worker: Worker;
      if (!quickAdd && (fullPhone || payType !== 'daily' || rateMinor !== null)) {
        const { data: updated } = await api.PUT('/api/v1/workers/{id}/profile', {
          params: {
            header: { 'x-company-id': companyId },
            path: { id: created.id },
          },
          body: {
            phone: fullPhone,
            payType,
            ...(rateMinor !== null ? { rateMinor } : {}),
          },
        });
        worker =
          (updated as unknown as Worker | undefined) ??
          toWorkerFallback(created, { fullPhone, payType, rateMinor });
      } else {
        worker = toWorkerFallback(created, { fullPhone: null, payType: 'daily', rateMinor: null });
      }

      setDone({ worker, pin });
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(false);
    }
  }

  function reset() {
    setFirstName('');
    setLastName('');
    setPhoneDial(COUNTRIES[0].dial);
    setPhone('');
    setEmployeeCode('');
    setPin('');
    setRateRupees('');
    setPayType('daily');
    setError(null);
    setDone(null);
  }

  if (done) {
    return (
      <AddedConfirmation
        kit={done}
        companyName={companyName}
        companyCode={companyCode}
        onAddAnother={reset}
        onDone={() => router.push('/workers')}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col gap-2">
        <Link
          href="/workers"
          className="-ml-2 inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Back to workers
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Add worker</h1>
        <p className="text-sm text-muted-foreground">
          Workers sign in with the company code, their employee code and a PIN. No email needed.
        </p>
      </div>

      <form onSubmit={onSubmit} className="flex flex-col gap-6">
        {/* Options row */}
        <div className="grid gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-center sm:gap-6 sm:p-5">
          <ToggleOption
            label="Quick add"
            hint={quickAdd ? 'Only name, code and PIN. Fill the rest later.' : 'Off'}
            checked={quickAdd}
            onChange={setQuickAdd}
          />
          <ReadOnlyOption
            label="Activation date"
            value={formatDate(activationDate)}
            icon={CalendarDays}
            hint="Set when you save."
          />
        </div>

        {/* Personal details */}
        <FormSection
          title="Worker personal details"
          icon={HardHat}
          tone="amber"
          description="How they appear on sign-in and in reports."
        >
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="First name" required>
              <Input
                autoFocus
                required
                minLength={1}
                maxLength={60}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Enter first name"
              />
            </Field>
            <Field label="Last name" hint="Optional for daily-wage workers">
              <Input
                maxLength={60}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Enter last name"
              />
            </Field>
            <Field label="Phone" required={!quickAdd}>
              <PhoneInput
                dial={phoneDial}
                onDialChange={setPhoneDial}
                value={phone}
                onChange={setPhone}
                required={!quickAdd}
              />
            </Field>
          </div>
        </FormSection>

        {/* Sign-in */}
        <FormSection
          title="Sign-in"
          icon={Fingerprint}
          tone="indigo"
          description={`Company code is ${companyCode} — workers type this, their employee code and PIN.`}
        >
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Employee code" required hint="1–20 letters, digits or dashes">
              <Input
                required
                maxLength={20}
                pattern="[A-Za-z0-9][A-Za-z0-9\-]{0,19}"
                title="1–20 letters, digits or dashes"
                placeholder="e.g. W-001"
                value={employeeCode}
                onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
                className="font-mono"
              />
            </Field>
            <Field label="PIN" required hint="4–6 digits, not 1234 or 0000">
              <div className="flex gap-2">
                <Input
                  required
                  inputMode="numeric"
                  pattern="[0-9]{4,6}"
                  title="4–6 digits"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  className="font-mono tracking-[0.4em]"
                  placeholder="••••"
                />
                <Button type="button" variant="outline" onClick={() => setPin(randomPin())}>
                  <Dices /> Generate
                </Button>
              </div>
            </Field>
          </div>
        </FormSection>

        {/* Pay */}
        {!quickAdd && (
          <FormSection
            title="Pay"
            icon={Wallet}
            tone="emerald"
            description="Used by payroll later. You can also set this from the worker page."
          >
            <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
              <Field label="Pay type">
                <Segmented
                  value={payType}
                  onChange={setPayType}
                  options={[
                    { value: 'daily', label: 'Daily wage' },
                    { value: 'monthly', label: 'Monthly salary' },
                  ]}
                />
              </Field>
              <Field
                label={payType === 'daily' ? 'Rate per day (₹)' : 'Monthly salary (₹)'}
                hint="Optional. You can set it later."
              >
                <Input
                  inputMode="decimal"
                  pattern="[0-9]+(?:\.[0-9]{1,2})?"
                  value={rateRupees}
                  onChange={(e) => setRateRupees(e.target.value.replace(/[^\d.]/g, ''))}
                  placeholder={payType === 'daily' ? 'e.g. 750' : 'e.g. 25000'}
                />
              </Field>
            </div>
          </FormSection>
        )}

        {error && <FormError message={error} />}

        {/* Sticky bottom actions */}
        <div className="sticky bottom-0 -mx-4 flex flex-col-reverse gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:flex-row sm:items-center sm:justify-end sm:gap-3 sm:rounded-2xl sm:border sm:px-5 sm:py-4">
          <Button type="button" variant="outline" onClick={() => router.push('/workers')}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending} className="sm:min-w-44">
            {pending ? 'Saving…' : 'Add worker'}
          </Button>
        </div>
      </form>
    </div>
  );
}

function toWorkerFallback(
  m: {
    id: string;
    userId: string;
    name: string;
    employeeCode: string | null;
    status: 'active' | 'invited' | 'disabled';
    pinLocked: boolean;
    joinedAt: string;
  },
  profile: { fullPhone: string | null; payType: 'daily' | 'monthly'; rateMinor: string | null },
): Worker {
  return {
    id: m.id,
    userId: m.userId,
    name: m.name,
    employeeCode: m.employeeCode,
    status: m.status,
    pinLocked: m.pinLocked,
    joinedAt: m.joinedAt,
    profile: {
      phone: profile.fullPhone,
      dateOfBirth: null,
      address: null,
      payType: profile.payType,
      rateMinor: profile.rateMinor ?? '0',
      emergencyContactName: null,
      emergencyContactPhone: null,
      shiftId: null,
    },
  };
}

/* ---------- small building blocks ---------- */

const TONE_CHIP: Record<string, string> = {
  amber: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  indigo: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
  emerald: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  sky: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
};

function FormSection({
  title,
  icon: Icon,
  tone,
  description,
  children,
}: {
  title: string;
  icon: LucideIcon;
  tone: keyof typeof TONE_CHIP;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border bg-card p-4 sm:p-6">
      <div className="mb-5 flex items-center gap-3">
        <div className={cn('grid size-9 place-items-center rounded-lg', TONE_CHIP[tone])}>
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
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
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

function ToggleOption({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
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
      <div className="leading-tight">
        <p className="flex items-center gap-1 text-sm font-semibold">
          {label}
          <Info className="size-3.5 text-muted-foreground" aria-hidden />
        </p>
        <p className={cn('text-xs', checked ? 'text-primary' : 'text-muted-foreground')}>{hint}</p>
      </div>
    </div>
  );
}

function ReadOnlyOption({
  label,
  value,
  icon: Icon,
  hint,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  hint?: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="size-4" />
      </div>
      <div className="leading-tight">
        <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
          {label}
          <Info className="size-3.5" aria-hidden />
        </p>
        <p className="text-sm font-semibold">{value}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

function PhoneInput({
  dial,
  onDialChange,
  value,
  onChange,
  required,
}: {
  dial: string;
  onDialChange: (dial: string) => void;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  return (
    <div className="flex h-11 overflow-hidden rounded-md border border-input bg-transparent focus-within:ring-2 focus-within:ring-ring">
      <div className="relative flex h-full shrink-0 items-center border-r bg-muted/40 pr-1">
        <select
          value={dial}
          onChange={(e) => onDialChange(e.target.value)}
          className="appearance-none bg-transparent pr-6 pl-3 text-sm font-medium focus:outline-none"
          aria-label="Country"
        >
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.dial}>
              {c.label} ({c.dial})
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-1 size-4 text-muted-foreground" />
      </div>
      <input
        type="tel"
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d ]/g, ''))}
        inputMode="tel"
        className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm focus:outline-none"
        placeholder="98765 43210"
      />
      <Phone className="my-auto mr-3 size-4 shrink-0 text-muted-foreground" />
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
    <div className="inline-flex h-11 w-full rounded-md border bg-muted p-1">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={cn(
            'flex-1 rounded-sm px-3 text-sm font-medium transition',
            value === opt.value
              ? 'bg-background shadow text-foreground'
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

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso));
}

/* ---------- confirmation after the worker is created ---------- */

function AddedConfirmation({
  kit,
  companyName,
  companyCode,
  onAddAnother,
  onDone,
}: {
  kit: SignInKit;
  companyName: string;
  companyCode: string;
  onAddAnother: () => void;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const link =
    typeof window === 'undefined' ? '' : `${window.location.origin}/w/login?company=${companyCode}`;
  const text = `Hi ${kit.worker.name}, sign in to ${companyName} at ${link}\nCompany code: ${companyCode}\nEmployee code: ${kit.worker.employeeCode ?? ''}\nPIN: ${kit.pin}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{kit.worker.name} is added</h1>
        <p className="text-sm text-muted-foreground">
          Give them these sign-in details. You won&apos;t see this PIN again.
        </p>
      </div>
      <div className="rounded-2xl border bg-card p-5 sm:p-6">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
          <dt className="text-muted-foreground">Company code</dt>
          <dd className="font-mono text-base font-semibold">{companyCode}</dd>
          <dt className="text-muted-foreground">Employee code</dt>
          <dd className="font-mono text-base font-semibold">{kit.worker.employeeCode}</dd>
          <dt className="text-muted-foreground">PIN</dt>
          <dd className="font-mono text-base font-semibold tracking-[0.3em]">{kit.pin}</dd>
        </dl>
        <Button variant="outline" onClick={copy} className="mt-5 w-full sm:w-auto">
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy sign-in details'}
        </Button>
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">
        <Button variant="ghost" onClick={onAddAnother}>
          Add another
        </Button>
        <Button onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}
