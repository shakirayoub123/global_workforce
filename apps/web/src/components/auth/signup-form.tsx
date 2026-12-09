'use client';

import Link from 'next/link';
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
import { signUp } from '@/lib/auth-client';
import { FormError } from './form-error';

/** Better Auth's default minimum; the API enforces it, this only gives early feedback. */
const MIN_PASSWORD_LENGTH = 8;

/** Set when signing up from an invitation link: the account must use the invited email. */
export type SignupInvite = { token: string; email: string; companyName: string };

export function SignupForm({ invite }: { invite?: SignupInvite }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const result = await signUp(
      String(form.get('name')).trim(),
      String(form.get('email')),
      String(form.get('password')),
    );
    if (result.ok) {
      // Invited people go back to accept; everyone else sets up their company next.
      router.replace(invite ? `/invite/${invite.token}` : '/onboarding');
      router.refresh();
      return;
    }
    setPending(false);
    setError(
      result.code.startsWith('USER_ALREADY_EXISTS')
        ? 'An account with this email already exists. Sign in instead.'
        : result.message,
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create your account</CardTitle>
        <CardDescription>
          {invite
            ? `Then you can join ${invite.companyName}.`
            : 'You can set up your company after signing up.'}
        </CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit}>
        <CardContent className="flex flex-col gap-4">
          <FormError message={error} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="name">Your name</Label>
            <Input id="name" name="name" autoComplete="name" required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              defaultValue={invite?.email}
              readOnly={!!invite}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              required
            />
            <p className="text-xs text-muted-foreground">
              At least {MIN_PASSWORD_LENGTH} characters.
            </p>
          </div>
        </CardContent>
        <CardFooter className="mt-6 flex flex-col gap-3">
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? 'Creating account…' : 'Create account'}
          </Button>
          <p className="text-sm text-muted-foreground">
            Already have an account?{' '}
            <Link
              href={invite ? `/login?invite=${invite.token}` : '/login'}
              className="text-foreground underline underline-offset-4"
            >
              Sign in
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
