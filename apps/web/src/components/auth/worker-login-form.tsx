'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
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
import { pinSignIn } from '@/lib/auth-client';
import { FormError } from './form-error';

const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'Wrong company code, employee code or PIN.',
  VALIDATION_ERROR: 'Check the codes, and that your PIN is 4–6 digits.',
};

/** Worker sign-in with company code, employee code and PIN (given by their admin). */
export function WorkerLoginForm({ companyCode }: { companyCode?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const result = await pinSignIn(
      String(form.get('companyCode')).trim(),
      String(form.get('employeeCode')).trim(),
      String(form.get('pin')),
    );
    if (result.ok) {
      router.replace('/dashboard');
      router.refresh();
      return;
    }
    setPending(false);
    setError(MESSAGES[result.code] ?? result.message);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Worker sign in</CardTitle>
        <CardDescription>Use the codes and PIN your admin gave you.</CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit}>
        <CardContent className="flex flex-col gap-4">
          <FormError message={error} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="companyCode">Company code</Label>
            <Input
              id="companyCode"
              name="companyCode"
              autoComplete="organization"
              autoCapitalize="none"
              defaultValue={companyCode}
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="employeeCode">Employee code</Label>
            <Input
              id="employeeCode"
              name="employeeCode"
              autoComplete="username"
              autoCapitalize="characters"
              className="uppercase"
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="pin">PIN</Label>
            <Input
              id="pin"
              name="pin"
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4,6}"
              title="4–6 digits"
              minLength={4}
              maxLength={6}
              autoComplete="current-password"
              className="tracking-[0.5em]"
              required
            />
          </div>
        </CardContent>
        <CardFooter className="mt-6 flex flex-col gap-3">
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? 'Signing in…' : 'Sign in'}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            Forgot your PIN? Your admin can set a new one.
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
