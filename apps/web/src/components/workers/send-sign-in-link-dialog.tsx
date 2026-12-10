'use client';

import { AlertTriangle, Check, Copy, ExternalLink, MessageCircle, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api } from '@/lib/api';

type Target = {
  workerId: string;
  workerName: string;
  workerPhone: string | null;
};

/**
 * One-click "send sign-in link" dialog, launched from the workers list row menu.
 * Generates a fresh link on open (which revokes any live one) and offers copy /
 * open / WhatsApp / SMS share. Delivery is click-to-share — the admin's own
 * WhatsApp/SMS app opens with the worker's number and the URL pre-filled, so
 * no backend SMS provider is needed.
 */
export function SendSignInLinkDialog({
  target,
  companyId,
  onClose,
}: {
  target: Target | null;
  companyId: string;
  onClose: () => void;
}) {
  const open = target !== null;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Send sign-in link</DialogTitle>
          <DialogDescription>
            {target
              ? `A fresh link for ${target.workerName}. This replaces any live link for them.`
              : null}
          </DialogDescription>
        </DialogHeader>

        {/* Keying on workerId remounts the body (and resets its state) when the
            admin picks a different worker without closing the dialog first. */}
        {target && <SignInLinkBody key={target.workerId} target={target} companyId={companyId} />}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SignInLinkBody({ target, companyId }: { target: Target; companyId: string }) {
  const [token, setToken] = useState<string | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const linkUrl = buildLinkUrl(token);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await api.POST('/api/v1/members/workers/{id}/sign-in-link', {
          params: { header: { 'x-company-id': companyId }, path: { id: target.workerId } },
        });
        if (cancelled) return;
        if (data) setToken(data.token);
        else setError(error?.message ?? 'Could not create the link. Please try again.');
      } catch {
        if (!cancelled) setError('Could not reach the server. Please try again.');
      } finally {
        if (!cancelled) setPending(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [target.workerId, companyId]);

  async function copy() {
    if (!linkUrl) return;
    try {
      await navigator.clipboard.writeText(linkUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  if (pending) return <p className="text-sm text-muted-foreground">Generating link…</p>;

  if (error) {
    return (
      <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
        {error}
      </p>
    );
  }

  if (!linkUrl) return null;

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-muted/40 p-4">
      <code className="break-all font-mono text-sm">{linkUrl}</code>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={copy}>
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <a
          href={linkUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent"
        >
          <ExternalLink className="size-4" /> Open as worker
        </a>
        {target.workerPhone && (
          <>
            <a
              href={whatsAppShareUrl(target.workerPhone, shareMessage(target.workerName, linkUrl))}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-sm font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
            >
              <MessageCircle className="size-4" /> WhatsApp
            </a>
            <a
              href={smsShareUrl(target.workerPhone, shareMessage(target.workerName, linkUrl))}
              className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent"
            >
              <Smartphone className="size-4" /> SMS
            </a>
          </>
        )}
      </div>
      {!target.workerPhone && (
        <div className="flex items-start gap-2 text-xs text-muted-foreground">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>
            No phone on this worker&apos;s profile — WhatsApp and SMS buttons are hidden. Copy the
            link and share it, or add a phone first.
          </span>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        This token is only shown once. Once you close this, you&apos;ll need to regenerate to see it
        again.
      </p>
    </div>
  );
}

function buildLinkUrl(token: string | null): string | null {
  if (!token) return null;
  if (typeof window === 'undefined') return `/worker?wl=${token}`;
  return `${window.location.origin}/worker?wl=${token}`;
}

function shareMessage(workerName: string, linkUrl: string): string {
  return `Hi ${workerName}, open this link to sign in: ${linkUrl}`;
}

function normalizeForWhatsApp(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function whatsAppShareUrl(phone: string, text: string): string {
  const normalized = normalizeForWhatsApp(phone);
  const encoded = encodeURIComponent(text);
  return normalized
    ? `https://wa.me/${normalized}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

function smsShareUrl(phone: string, text: string): string {
  return `sms:${phone.replace(/\s+/g, '')}?body=${encodeURIComponent(text)}`;
}
