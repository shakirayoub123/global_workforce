'use client';

import type { Invitation, InviteRole } from '@workforce/validators';
import { Check, Copy, MailPlus, RefreshCw, X } from 'lucide-react';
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
import { inviteLink } from '@/lib/invite';

const ROLE_LABEL: Record<InviteRole, string> = { admin: 'Admin', manager: 'Manager' };

const date = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Kolkata',
});

type DialogState =
  { step: 'closed' } | { step: 'form' } | { step: 'link'; email: string; link: string };

/**
 * Admins invite managers and admins by email. There's no email sending yet,
 * so the admin copies the link and sends it themselves.
 */
export function InvitationsPanel({
  initialInvitations,
  companyId,
}: {
  initialInvitations: Invitation[];
  companyId: string;
}) {
  const [invitations, setInvitations] = useState(initialInvitations);
  const [dialog, setDialog] = useState<DialogState>({ step: 'closed' });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const header = { 'x-company-id': companyId };

  /** Creates (or replaces) an invitation and returns its link, or an error message. */
  async function invite(email: string, role: InviteRole): Promise<string | { error: string }> {
    try {
      const { data, error } = await api.POST('/api/v1/invitations', {
        params: { header },
        body: { email, role },
      });
      if (!data) return { error: error?.message ?? 'Something went wrong. Please try again.' };
      setInvitations((all) => [
        data.invitation,
        ...all.filter((i) => i.email !== data.invitation.email),
      ]);
      return inviteLink(data.token);
    } catch {
      return { error: 'Could not reach the server. Please try again.' };
    }
  }

  async function resend(invitation: Invitation) {
    setBusyId(invitation.id);
    setError(null);
    const result = await invite(invitation.email, invitation.role);
    setBusyId(null);
    if (typeof result === 'string')
      setDialog({ step: 'link', email: invitation.email, link: result });
    else setError(result.error);
  }

  async function cancel(invitation: Invitation) {
    setBusyId(invitation.id);
    setError(null);
    try {
      const { response, error } = await api.DELETE('/api/v1/invitations/{id}', {
        params: { header, path: { id: invitation.id } },
      });
      if (response.ok) setInvitations((all) => all.filter((i) => i.id !== invitation.id));
      else setError(error?.message ?? 'Could not cancel the invitation.');
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="grid gap-1">
          <CardTitle>Invitations</CardTitle>
          <CardDescription>
            {invitations.length === 0
              ? 'Invite admins and managers by email. Workers join with an employee code and PIN.'
              : `${invitations.length} waiting to be accepted.`}
          </CardDescription>
        </div>
        <Button onClick={() => setDialog({ step: 'form' })}>
          <MailPlus /> Invite people
        </Button>
      </CardHeader>

      {(invitations.length > 0 || error) && (
        <CardContent className="flex flex-col gap-3">
          {error && <FormError message={error} />}
          <ul className="divide-y rounded-lg border">
            {invitations.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <div className="grid min-w-0 flex-1 leading-tight">
                  <span className="truncate font-medium">{i.email}</span>
                  <span className="text-xs text-muted-foreground">
                    Invited by {i.invitedByName} on {date.format(new Date(i.createdAt))}
                  </span>
                </div>
                <Badge variant="secondary">{ROLE_LABEL[i.role]}</Badge>
                {i.expired ? (
                  <Badge className="bg-destructive/10 text-destructive">Expired</Badge>
                ) : (
                  <Badge className="bg-amber-500/10 text-amber-700 dark:text-amber-400">
                    Until {date.format(new Date(i.expiresAt))}
                  </Badge>
                )}
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busyId === i.id}
                    onClick={() => resend(i)}
                  >
                    <RefreshCw /> New link
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    disabled={busyId === i.id}
                    onClick={() => cancel(i)}
                  >
                    <X /> Cancel
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      )}

      <Dialog
        open={dialog.step !== 'closed'}
        onOpenChange={(open) => {
          if (!open) setDialog({ step: 'closed' });
        }}
      >
        <DialogContent className="sm:max-w-md">
          {dialog.step === 'link' ? (
            <InviteLinkStep
              email={dialog.email}
              link={dialog.link}
              onAnother={() => setDialog({ step: 'form' })}
              onDone={() => setDialog({ step: 'closed' })}
            />
          ) : (
            <InviteFormStep
              onInvite={invite}
              onCreated={(email, link) => setDialog({ step: 'link', email, link })}
            />
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function InviteFormStep({
  onInvite,
  onCreated,
}: {
  onInvite: (email: string, role: InviteRole) => Promise<string | { error: string }>;
  onCreated: (email: string, link: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email')).trim().toLowerCase();
    setPending(true);
    setError(null);
    const result = await onInvite(email, form.get('role') as InviteRole);
    setPending(false);
    if (typeof result === 'string') onCreated(email, result);
    else setError(result.error);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Invite someone</DialogTitle>
        <DialogDescription>
          You&apos;ll get a link to send them. It works for 7 days, for this email only.
        </DialogDescription>
      </DialogHeader>
      <FormError message={error} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="invite-email">Email</Label>
        <Input id="invite-email" name="email" type="email" required autoFocus />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="invite-role">Role</Label>
        <select
          id="invite-role"
          name="role"
          defaultValue="manager"
          className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
        >
          <option value="manager">Manager: runs sites, attendance and leave</option>
          <option value="admin">Admin: everything, including billing and the team</option>
        </select>
      </div>
      <DialogFooter>
        <Button type="submit" disabled={pending}>
          {pending ? 'Creating link…' : 'Create invitation link'}
        </Button>
      </DialogFooter>
    </form>
  );
}

function InviteLinkStep({
  email,
  link,
  onAnother,
  onDone,
}: {
  email: string;
  link: string;
  onAnother: () => void;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Send this link to {email}</DialogTitle>
        <DialogDescription>
          Email isn&apos;t set up yet, so share it yourself (email, WhatsApp…). You won&apos;t see
          this link again; use &ldquo;New link&rdquo; if it&apos;s lost.
        </DialogDescription>
      </DialogHeader>
      <div className="flex gap-2">
        <Input
          readOnly
          value={link}
          aria-label="Invitation link"
          className="font-mono text-xs"
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button variant="outline" onClick={copy} aria-label="Copy link">
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onAnother}>
          Invite another
        </Button>
        <Button onClick={onDone}>Done</Button>
      </DialogFooter>
    </div>
  );
}
