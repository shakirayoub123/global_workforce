'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { signOut } from '@/lib/auth-client';
import { rememberCompany } from '@/lib/current-company';

/** Joins the company, then opens its dashboard. */
export function AcceptInvite({ token }: { token: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setPending(true);
    setError(null);
    try {
      const { data, error } = await api.POST('/api/v1/invitations/accept', { body: { token } });
      if (data) {
        rememberCompany(data.companyId);
        router.replace('/dashboard');
        router.refresh();
        return;
      }
      setError(error?.message ?? 'Something went wrong. Please try again.');
    } catch {
      setError('Could not reach the server. Please try again.');
    }
    setPending(false);
  }

  return (
    <div className="flex w-full flex-col gap-3">
      <FormError message={error} />
      <Button className="w-full" onClick={accept} disabled={pending}>
        {pending ? 'Joining…' : 'Accept invitation'}
      </Button>
    </div>
  );
}

/** Signed in with the wrong email: sign out and come back through the login page. */
export function SwitchAccount({ token }: { token: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function switchAccount() {
    setPending(true);
    await signOut();
    router.replace(`/login?invite=${token}`);
    router.refresh();
  }

  return (
    <Button variant="outline" className="w-full" onClick={switchAccount} disabled={pending}>
      {pending ? 'Signing out…' : 'Sign in with another account'}
    </Button>
  );
}
