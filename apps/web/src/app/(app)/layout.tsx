import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppHeader } from '@/components/app/app-header';
import { AppSidebar } from '@/components/app/app-sidebar';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getCurrentMembership, getMe } from '@/lib/api-server';

/** Shell for signed-in pages. GET /api/v1/me is the real session check. */
export default async function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  const me = await getMe();
  if (!me) redirect('/login');
  // Every signed-in page needs a company the user is active in: set one up first.
  const current = await getCurrentMembership();
  if (!current) redirect('/onboarding');

  // Workers get a full-bleed, phone-first shell (plan §8). Staff see the admin
  // sidebar + header layout.
  if (current.role === 'worker') {
    return <div className="flex min-h-svh flex-col bg-background">{children}</div>;
  }

  return (
    <TooltipProvider delay={0}>
      <SidebarProvider>
        <AppSidebar me={me} current={current} />
        <SidebarInset className="min-w-0">
          <AppHeader user={me.user} />
          <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
