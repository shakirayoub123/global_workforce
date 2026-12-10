'use client';

import type { WorkerSignInLink } from '@workforce/validators';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Link as LinkIcon,
  MessageCircle,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

export function WorkerSignInLinkPanel({
  workerId,
  workerName,
  workerPhone,
  companyId,
  initialLink,
}: {
  workerId: string;
  workerName: string;
  /** Worker's phone (as entered by the admin). Enables WhatsApp/SMS share buttons. */
  workerPhone: string | null;
  companyId: string;
  initialLink: WorkerSignInLink | null;
}) {
  const [link, setLink] = useState<WorkerSignInLink | null>(initialLink);
  const [token, setToken] = useState<string | null>(null);
  const [pending, setPending] = useState<'create' | 'revoke' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const linkUrl = buildLinkUrl(token);

  async function create() {
    setPending('create');
    setError(null);
    setCopied(false);
    try {
      const { data, error } = await api.POST('/api/v1/members/workers/{id}/sign-in-link', {
        params: { header: { 'x-company-id': companyId }, path: { id: workerId } },
      });
      if (data) {
        setToken(data.token);
        setLink({
          hasLink: data.hasLink,
          createdAt: data.createdAt,
          expiresAt: data.expiresAt,
          lastUsedAt: data.lastUsedAt,
        });
      } else {
        setError(error?.message ?? 'Could not create the link. Please try again.');
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(null);
    }
  }

  async function revoke() {
    if (!confirm(`Revoke ${workerName}'s sign-in link? Anyone holding it will be locked out.`)) {
      return;
    }
    setPending('revoke');
    setError(null);
    try {
      const { response, error } = await api.DELETE('/api/v1/members/workers/{id}/sign-in-link', {
        params: { header: { 'x-company-id': companyId }, path: { id: workerId } },
      });
      if (response.status === 204) {
        setLink({ hasLink: false, createdAt: null, expiresAt: null, lastUsedAt: null });
        setToken(null);
      } else {
        setError(error?.message ?? 'Could not revoke the link.');
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(null);
    }
  }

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

  const active = Boolean(link?.hasLink);

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <CardTitle className="flex items-center gap-2">
            <LinkIcon className="size-5 text-muted-foreground" /> Sign-in link
          </CardTitle>
          <CardDescription>
            Open the worker view in any browser without a PIN. Keeps your admin session alive — the
            link uses a separate cookie (<span className="font-mono text-xs">wf_worker</span>).
          </CardDescription>
        </div>
        {active ? (
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={create} disabled={pending !== null}>
              Regenerate
            </Button>
            <Button variant="ghost" onClick={revoke} disabled={pending !== null}>
              <Trash2 className="size-4" /> Revoke
            </Button>
          </div>
        ) : (
          <Button onClick={create} disabled={pending !== null}>
            {pending === 'create' ? 'Creating…' : 'Generate link'}
          </Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error && (
          <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        {active && !token && (
          <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <div className="flex flex-col gap-0.5">
              <p className="font-medium">A link exists, but the token is only shown once.</p>
              <p className="text-xs">
                If you&apos;ve lost it, hit <strong>Regenerate</strong> to make a new one. The old
                link will stop working.
              </p>
            </div>
          </div>
        )}

        {token && linkUrl && (
          <div className="flex flex-col gap-2 rounded-xl border bg-muted/40 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              New sign-in link
            </p>
            <code className="break-all font-mono text-sm">{linkUrl}</code>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={copy}>
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied ? 'Copied' : 'Copy link'}
              </Button>
              <a
                href={linkUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent"
              >
                <ExternalLink className="size-4" /> Open as worker
              </a>
              {workerPhone && (
                <>
                  <a
                    href={whatsAppShareUrl(workerPhone, shareMessage(workerName, linkUrl))}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-sm font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                  >
                    <MessageCircle className="size-4" /> WhatsApp
                  </a>
                  <a
                    href={smsShareUrl(workerPhone, shareMessage(workerName, linkUrl))}
                    className="inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent"
                  >
                    <Smartphone className="size-4" /> SMS
                  </a>
                </>
              )}
              <span className="text-xs text-muted-foreground">
                This token is only shown once. Copy it now.
              </span>
            </div>
            {!workerPhone && (
              <p className="text-xs text-muted-foreground">
                Add a phone to this worker&apos;s profile to send the link over WhatsApp or SMS.
              </p>
            )}
          </div>
        )}

        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <StatusCell label="Status">
            {active ? (
              <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                Active
              </Badge>
            ) : (
              <Badge variant="secondary">No link</Badge>
            )}
          </StatusCell>
          <StatusCell label="Created">
            <span className={cn(!active && 'text-muted-foreground')}>
              {formatDate(link?.createdAt ?? null)}
            </span>
          </StatusCell>
          <StatusCell label="Last used">
            <span className={cn(!link?.lastUsedAt && 'text-muted-foreground')}>
              {formatDate(link?.lastUsedAt ?? null)}
            </span>
          </StatusCell>
        </dl>
      </CardContent>
    </Card>
  );
}

function StatusCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children}</dd>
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

/** Digits only, with country code, no +. Indian 10-digit numbers get a 91 prefix. */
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
  // iOS uses `?body=`, Android historically used `?body=` too; both honor it now.
  return `sms:${phone.replace(/\s+/g, '')}?body=${encodeURIComponent(text)}`;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}
