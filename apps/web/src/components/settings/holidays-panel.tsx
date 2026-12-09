'use client';

import type { Holiday } from '@workforce/validators';
import { ChevronLeft, ChevronRight, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';

const dateFormat = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC', // a holiday is a calendar date, not an instant
});

/** The company's holiday calendar for one year. Admins add and remove; managers read. */
export function HolidaysPanel({
  companyId,
  year,
  holidays,
  canEdit,
}: {
  companyId: string;
  year: number;
  holidays: Holiday[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const header = { 'x-company-id': companyId };

  async function onAdd(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const { error } = await api.POST('/api/v1/holidays', {
        params: { header },
        body: { date, name },
      });
      if (error) {
        setError(error.message);
      } else {
        setDate('');
        setName('');
        if (Number(date.slice(0, 4)) === year) router.refresh();
        else router.push(`/settings?year=${date.slice(0, 4)}`, { scroll: false });
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(false);
    }
  }

  async function remove(h: Holiday) {
    if (!window.confirm(`Remove ${h.name}?`)) return;
    setError(null);
    const { error } = await api.DELETE('/api/v1/holidays/{id}', {
      params: { header, path: { id: h.id } },
    });
    if (error) setError(error.message);
    else router.refresh();
  }

  const yearLink = (y: number) => (
    <Link
      href={`/settings?year=${y}`}
      scroll={false}
      aria-label={`Holidays in ${y}`}
      className={buttonVariants({ size: 'sm', variant: 'ghost', className: 'size-8 p-0' })}
    >
      {y < year ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
    </Link>
  );

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <CardTitle>Holidays</CardTitle>
          <CardDescription>Nobody is marked absent on a holiday.</CardDescription>
        </div>
        <div className="flex items-center gap-1">
          {yearLink(year - 1)}
          <span className="w-12 text-center font-medium tabular-nums">{year}</span>
          {yearLink(year + 1)}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <FormError message={error} />
        {holidays.length === 0 ? (
          <p className="text-sm text-muted-foreground">No holidays in {year} yet.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {holidays.map((h) => (
              <li key={h.id} className="flex items-center gap-4 p-3">
                <span className="w-28 text-sm text-muted-foreground tabular-nums">
                  {dateFormat.format(new Date(`${h.date}T00:00:00Z`))}
                </span>
                <span className="flex-1 font-medium">{h.name}</span>
                {canEdit && (
                  <Button size="sm" variant="ghost" onClick={() => void remove(h)} title="Remove">
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <form onSubmit={onAdd} className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="holiday-date">Date</Label>
              <Input
                id="holiday-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="flex min-w-48 flex-1 flex-col gap-2">
              <Label htmlFor="holiday-name">Name</Label>
              <Input
                id="holiday-name"
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Diwali"
              />
            </div>
            <Button type="submit" disabled={pending}>
              {pending ? 'Adding…' : 'Add holiday'}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
