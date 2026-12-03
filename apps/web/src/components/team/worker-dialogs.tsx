'use client';

import { newPinSchema, type Member } from '@workforce/validators';
import { Check, Copy, Dices } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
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

/** A random 4-digit PIN that passes the "not guessable" rule. */
function randomPin(): string {
  for (;;) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0]! % 10_000;
    const pin = String(n).padStart(4, '0');
    if (newPinSchema.safeParse(pin).success) return pin;
  }
}

function PinField({ pin, onChange }: { pin: string; onChange: (pin: string) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="worker-pin">PIN</Label>
      <div className="flex gap-2">
        <Input
          id="worker-pin"
          name="pin"
          inputMode="numeric"
          pattern="[0-9]{4,6}"
          title="4–6 digits"
          maxLength={6}
          required
          value={pin}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
          className="font-mono tracking-[0.4em]"
        />
        <Button type="button" variant="outline" onClick={() => onChange(randomPin())}>
          <Dices /> Generate
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        4–6 digits. Avoid easy ones like 1234 or 0000.
      </p>
    </div>
  );
}

/** What the admin hands to the worker. The PIN is shown only here, once. */
function SignInDetails({
  name,
  companyCode,
  employeeCode,
  pin,
}: {
  name: string;
  companyCode: string;
  employeeCode: string;
  pin: string;
}) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/login?company=${companyCode}`;
  const text = `Hi ${name}, sign in to Workforce at ${link}\nCompany code: ${companyCode}\nEmployee code: ${employeeCode}\nPIN: ${pin}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-lg border bg-muted/40 p-4 text-sm">
        <dt className="text-muted-foreground">Company code</dt>
        <dd className="font-mono font-medium">{companyCode}</dd>
        <dt className="text-muted-foreground">Employee code</dt>
        <dd className="font-mono font-medium">{employeeCode}</dd>
        <dt className="text-muted-foreground">PIN</dt>
        <dd className="font-mono font-medium tracking-[0.3em]">{pin}</dd>
      </dl>
      <p className="text-xs text-muted-foreground">
        They sign in on the <strong>Worker</strong> tab of the login page. You won&apos;t see this
        PIN again; set a new one if it&apos;s lost.
      </p>
      <Button variant="outline" onClick={copy}>
        {copied ? <Check /> : <Copy />}
        {copied ? 'Copied' : 'Copy sign-in details'}
      </Button>
    </div>
  );
}

const fail = (message?: string) => message ?? 'Something went wrong. Please try again.';

export function AddWorkerDialog({
  open,
  onOpenChange,
  companyId,
  companyCode,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  companyCode: string;
  onAdded: (member: Member) => void;
}) {
  const [pin, setPin] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<{ member: Member; pin: string } | null>(null);

  function reset(nextOpen: boolean) {
    if (!nextOpen) {
      setAdded(null);
      setError(null);
      setPin('');
    }
    onOpenChange(nextOpen);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const { data, error } = await api.POST('/api/v1/members/workers', {
        params: { header: { 'x-company-id': companyId } },
        body: {
          name: String(form.get('name')).trim(),
          employeeCode: String(form.get('employeeCode')).trim(),
          pin,
        },
      });
      if (data) {
        onAdded(data);
        setAdded({ member: data, pin });
      } else setError(fail(error?.message));
    } catch {
      setError('Could not reach the server. Please try again.');
    }
    setPending(false);
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent className="sm:max-w-md">
        {added ? (
          <>
            <DialogHeader>
              <DialogTitle>{added.member.name} is added</DialogTitle>
              <DialogDescription>Give them these sign-in details.</DialogDescription>
            </DialogHeader>
            <SignInDetails
              name={added.member.name}
              companyCode={companyCode}
              employeeCode={added.member.employeeCode ?? ''}
              pin={added.pin}
            />
            <DialogFooter>
              <Button
                variant="ghost"
                onClick={() => {
                  setAdded(null);
                  setPin('');
                }}
              >
                Add another
              </Button>
              <Button onClick={() => reset(false)}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Add a worker</DialogTitle>
              <DialogDescription>
                Workers sign in with the company code, their employee code and a PIN. No email
                needed.
              </DialogDescription>
            </DialogHeader>
            <FormError message={error} />
            <div className="flex flex-col gap-2">
              <Label htmlFor="worker-name">Full name</Label>
              <Input
                id="worker-name"
                name="name"
                required
                minLength={2}
                maxLength={100}
                autoFocus
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="worker-code">Employee code</Label>
              <Input
                id="worker-code"
                name="employeeCode"
                required
                maxLength={20}
                pattern="[A-Za-z0-9][A-Za-z0-9\-]{0,19}"
                title="1–20 letters, digits or dashes"
                placeholder="e.g. W-001"
                className="font-mono uppercase"
              />
            </div>
            <PinField pin={pin} onChange={setPin} />
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                {pending ? 'Adding…' : 'Add worker'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function SetPinDialog({
  member,
  onClose,
  companyId,
  companyCode,
  onUpdated,
}: {
  member: Member | null;
  onClose: () => void;
  companyId: string;
  companyCode: string;
  onUpdated: (member: Member) => void;
}) {
  const [pin, setPin] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  function close() {
    setPin('');
    setError(null);
    setDone(null);
    onClose();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!member) return;
    setPending(true);
    setError(null);
    try {
      const { data, error } = await api.PUT('/api/v1/members/{id}/pin', {
        params: { header: { 'x-company-id': companyId }, path: { id: member.id } },
        body: { pin },
      });
      if (data) {
        onUpdated(data);
        setDone(pin);
      } else setError(fail(error?.message));
    } catch {
      setError('Could not reach the server. Please try again.');
    }
    setPending(false);
  }

  return (
    <Dialog open={member !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-md">
        {member && done ? (
          <>
            <DialogHeader>
              <DialogTitle>New PIN for {member.name}</DialogTitle>
              <DialogDescription>Their old PIN no longer works.</DialogDescription>
            </DialogHeader>
            <SignInDetails
              name={member.name}
              companyCode={companyCode}
              employeeCode={member.employeeCode ?? ''}
              pin={done}
            />
            <DialogFooter>
              <Button onClick={close}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Set a new PIN</DialogTitle>
              <DialogDescription>
                {member?.name}
                {member?.pinLocked
                  ? ' is locked out after too many wrong PINs. A new PIN unlocks them.'
                  : ' will need this new PIN to sign in.'}
              </DialogDescription>
            </DialogHeader>
            <FormError message={error} />
            <PinField pin={pin} onChange={setPin} />
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                {pending ? 'Saving…' : 'Set PIN'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
