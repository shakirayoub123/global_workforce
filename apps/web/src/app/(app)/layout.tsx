import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { Sidebar } from '@/components/app/sidebar';
import { SignOutButton } from '@/components/app/sign-out-button';
import { getMe } from '@/lib/api-server';

/** Shell for signed-in pages. GET /api/v1/me is the real session check. */
export default async function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  const me = await getMe();
  if (!me) redirect('/login');

  const company = me.memberships[0];

  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-3 border-b px-4 md:px-6">
          <div className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
            {company ? company.companyName : 'No company yet'}
          </div>
          <div className="hidden text-right text-sm leading-tight sm:block">
            <div className="font-medium">{me.user.name}</div>
            <div className="text-xs text-muted-foreground">{me.user.email}</div>
          </div>
          <SignOutButton />
        </header>
        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
