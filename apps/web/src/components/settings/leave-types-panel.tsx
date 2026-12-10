'use client';

import type { LeaveType } from '@workforce/validators';
import { Pencil, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';

type Draft = { name: string; code: string; yearlyDays: string; paid: boolean };

const emptyDraft: Draft = { name: '', code: '', yearlyDays: '12', paid: true };

const toDraft = (t: LeaveType): Draft => ({
  name: t.name,
  code: t.code,
  yearlyDays: t.yearlyDays === null ? '' : String(t.yearlyDays),
  paid: t.paid,
});

/** An empty box means no limit. */
const toBody = (d: Draft) => ({
  name: d.name,
  code: d.code,
  yearlyDays: d.yearlyDays.trim() === '' ? null : Number(d.yearlyDays),
  paid: d.paid,
});

/** Leave types with their yearly quota. Admins add, edit and remove; managers read. */
export function LeaveTypesPanel({
  companyId,
  types,
  canEdit,
}: {
  companyId: string;
  types: LeaveType[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const header = { 'x-company-id': companyId };

  async function remove(t: LeaveType) {
    if (!window.confirm(`Remove ${t.name}? Leave already taken stays on record.`)) return;
    setError(null);
    const { error } = await api.DELETE('/api/v1/leave-types/{id}', {
      params: { header, path: { id: t.id } },
    });
    if (error) setError(error.message);
    else router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Leave types</CardTitle>
        <CardDescription>
          Days each worker gets per calendar year. Weekly offs and holidays inside a leave are not
          counted. Change one worker&rsquo;s quota on the Leave page.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <FormError message={error} />
        {types.length === 0 ? (
          <p className="text-sm text-muted-foreground">No leave types yet.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {types.map((t) =>
              editing === t.id ? (
                <li key={t.id} className="p-3">
                  <LeaveTypeForm
                    companyId={companyId}
                    type={t}
                    onDone={() => {
                      setEditing(null);
                      router.refresh();
                    }}
                    onCancel={() => setEditing(null)}
                  />
                </li>
              ) : (
                <li key={t.id} className="flex items-center gap-4 p-3">
                  <span className="w-14 font-mono text-sm font-semibold">{t.code}</span>
                  <span className="flex-1 font-medium">{t.name}</span>
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {t.yearlyDays === null ? 'No limit' : `${t.yearlyDays} days / year`}
                  </span>
                  <Badge variant={t.paid ? 'secondary' : 'outline'}>
                    {t.paid ? 'Paid' : 'Unpaid'}
                  </Badge>
                  {canEdit && (
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Edit"
                        onClick={() => setEditing(t.id)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        title="Remove"
                        onClick={() => void remove(t)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  )}
                </li>
              ),
            )}
          </ul>
        )}
        {canEdit && editing === null && (
          <LeaveTypeForm companyId={companyId} onDone={() => router.refresh()} />
        )}
      </CardContent>
    </Card>
  );
}

function LeaveTypeForm({
  companyId,
  type,
  onDone,
  onCancel,
}: {
  companyId: string;
  type?: LeaveType;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(type ? toDraft(type) : emptyDraft);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const id = type?.id ?? 'new';

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const params = { header: { 'x-company-id': companyId } };
      const { error } = type
        ? await api.PATCH('/api/v1/leave-types/{id}', {
            params: { ...params, path: { id: type.id } },
            body: toBody(draft),
          })
        : await api.POST('/api/v1/leave-types', { params, body: toBody(draft) });
      if (error) {
        setError(error.message);
      } else {
        if (!type) setDraft(emptyDraft);
        onDone();
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-48 flex-1 flex-col gap-2">
          <Label htmlFor={`lt-name-${id}`}>Name</Label>
          <Input
            id={`lt-name-${id}`}
            required
            minLength={2}
            maxLength={60}
            value={draft.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="e.g. Earned leave"
          />
        </div>
        <div className="flex w-24 flex-col gap-2">
          <Label htmlFor={`lt-code-${id}`}>Code</Label>
          <Input
            id={`lt-code-${id}`}
            required
            maxLength={6}
            value={draft.code}
            onChange={(e) => set('code', e.target.value.toUpperCase())}
            placeholder="EL"
          />
        </div>
        <div className="flex w-32 flex-col gap-2">
          <Label htmlFor={`lt-days-${id}`}>Days / year</Label>
          <Input
            id={`lt-days-${id}`}
            type="number"
            min={0}
            max={366}
            step={0.5}
            value={draft.yearlyDays}
            onChange={(e) => set('yearlyDays', e.target.value)}
            placeholder="No limit"
          />
        </div>
        <label className="flex h-8 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.paid}
            onChange={(e) => set('paid', e.target.checked)}
            className="size-4"
          />
          Paid
        </label>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : type ? 'Save' : 'Add leave type'}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      <FormError message={error} />
    </form>
  );
}
