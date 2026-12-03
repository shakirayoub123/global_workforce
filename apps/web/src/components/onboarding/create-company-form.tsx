'use client';

import { DEFAULT_TIME_ZONE } from '@workforce/validators';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { rememberCompany } from '@/lib/current-company';

/** Common zones for our customers; the API accepts any IANA zone. */
const TIME_ZONES = [
  { value: 'Asia/Kolkata', label: 'India (IST, UTC+5:30)' },
  { value: 'Asia/Dubai', label: 'UAE (GST, UTC+4)' },
  { value: 'Asia/Riyadh', label: 'Saudi Arabia (UTC+3)' },
  { value: 'Asia/Qatar', label: 'Qatar (UTC+3)' },
  { value: 'Asia/Kathmandu', label: 'Nepal (UTC+5:45)' },
  { value: 'Asia/Dhaka', label: 'Bangladesh (UTC+6)' },
  { value: 'Asia/Colombo', label: 'Sri Lanka (UTC+5:30)' },
  { value: 'Asia/Singapore', label: 'Singapore (UTC+8)' },
  { value: 'Africa/Nairobi', label: 'Kenya (UTC+3)' },
  { value: 'Europe/London', label: 'United Kingdom' },
  { value: 'UTC', label: 'UTC' },
];

export function CreateCompanyForm({ firstCompany }: { firstCompany: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const { data, error } = await api.POST('/api/v1/companies', {
        body: { name: String(form.get('name')), timezone: String(form.get('timezone')) },
      });
      if (data) {
        rememberCompany(data.company.id); // work in the new company
        router.replace('/dashboard');
        router.refresh();
        return;
      }
      setError(error?.message ?? 'Something went wrong. Please try again.');
    } catch {
      setError("Can't reach the server. Check your connection.");
    }
    setPending(false);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{firstCompany ? 'Set up your company' : 'Create another company'}</CardTitle>
        <CardDescription>
          Your 14-day free trial starts now. No card needed. You&apos;ll be the company admin.
        </CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit}>
        <CardContent className="flex flex-col gap-4">
          <FormError message={error} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="name">Company name</Label>
            <Input
              id="name"
              name="name"
              placeholder="e.g. Acme Builders Pvt. Ltd."
              autoComplete="organization"
              minLength={2}
              maxLength={100}
              required
              autoFocus
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="timezone">Time zone</Label>
            <select
              id="timezone"
              name="timezone"
              defaultValue={DEFAULT_TIME_ZONE}
              className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            >
              {TIME_ZONES.map((tz) => (
                <option key={tz.value} value={tz.value}>
                  {tz.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              Used for shifts, late marks and payroll days.
            </p>
          </div>
        </CardContent>
        <CardFooter className="mt-6">
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? 'Creating…' : 'Create company'}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
