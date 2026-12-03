import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppHeader } from '@/components/app/app-header';
import { AppSidebar } from '@/components/app/app-sidebar';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getMe } from '@/lib/api-server';

/** Shell for signed-in pages. GET /api/v1/me is the real session check. */
export default async function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  const me = await getMe();
  if (!me) redirect('/login');
  // Every signed-in page needs a company: set one up first.
  if (me.memberships.length === 0) redirect('/onboarding');

  return (
    <TooltipProvider delay={0}>
      <SidebarProvider>
        <AppSidebar me={me} />
        <SidebarInset className="min-w-0">
          <AppHeader user={me.user} />
          <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
