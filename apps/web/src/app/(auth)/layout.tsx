import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { getMe } from '@/lib/api-server';

export default async function AuthLayout({ children }: Readonly<{ children: ReactNode }>) {
  // Already signed in? Go to the dashboard. If the API is down, still show the form.
  const me = await getMe().catch(() => null);
  if (me) redirect('/dashboard');

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-muted/40 p-6">
      <div className="text-xl font-semibold tracking-tight">Workforce</div>
      <div className="w-full max-w-sm">{children}</div>
    </main>
  );
}
