'use client';

import { Bell, BellOff, CircleHelp, Keyboard, LifeBuoy, LogOut, BookOpen } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { Fragment } from 'react';
import { ThemeToggle } from '@/components/theme-toggle';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SidebarTrigger } from '@/components/ui/sidebar';
import type { Me } from '@/lib/api-server';
import { shownEmail } from '@/lib/display';
import { signOut } from '@/lib/auth-client';
import { initials } from './nav-user';

function useBreadcrumb(): string[] {
  return usePathname()
    .split('/')
    .filter(Boolean)
    .map((s) => s.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
}

/** Sticky, translucent header: sidebar toggle, breadcrumb, notifications, help, theme, user. */
export function AppHeader({ user }: { user: Me['user'] }) {
  const crumbs = useBreadcrumb();

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-2 rounded-t-xl border-b bg-background/80 px-4 backdrop-blur supports-backdrop-filter:bg-background/60">
      <SidebarTrigger className="-ml-1" />
      <div className="mr-1 h-5 w-px shrink-0 self-center bg-border" />
      <Breadcrumb className="hidden sm:block">
        <BreadcrumbList>
          {crumbs.map((c, i) => (
            <Fragment key={c}>
              <BreadcrumbItem>
                <BreadcrumbPage className={i < crumbs.length - 1 ? 'text-muted-foreground' : ''}>
                  {c}
                </BreadcrumbPage>
              </BreadcrumbItem>
              {i < crumbs.length - 1 && <BreadcrumbSeparator />}
            </Fragment>
          ))}
        </BreadcrumbList>
      </Breadcrumb>

      <div className="ml-auto flex items-center gap-1">
        <NotificationsMenu />
        <HelpMenu />
        <ThemeToggle />
        <div className="mx-1 h-6 w-px shrink-0 self-center bg-border" />
        <UserMenu user={user} />
      </div>
    </header>
  );
}

/** Leave requests, late check-ins etc. will land here (notification service, later sprints). */
function NotificationsMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon" className="rounded-full" aria-label="Notifications" />
        }
      >
        <Bell className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 rounded-lg">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-sm text-foreground">Notifications</DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
          <div className="rounded-full bg-muted p-2.5 text-muted-foreground">
            <BellOff className="size-5" />
          </div>
          <p className="text-sm font-medium">You&apos;re all caught up</p>
          <p className="text-xs text-muted-foreground">
            Leave requests, late check-ins and approvals will appear here.
          </p>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function HelpMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" className="rounded-full" aria-label="Help" />}
      >
        <CircleHelp className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 rounded-lg">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Help</DropdownMenuLabel>
          <DropdownMenuItem disabled>
            <BookOpen /> Help centre
            <span className="ml-auto text-[10px] tracking-wide uppercase">Soon</span>
          </DropdownMenuItem>
          <DropdownMenuItem disabled>
            <Keyboard /> Keyboard shortcuts
            <span className="ml-auto text-[10px] tracking-wide uppercase">Soon</span>
          </DropdownMenuItem>
          <DropdownMenuItem disabled>
            <LifeBuoy /> Contact support
            <span className="ml-auto text-[10px] tracking-wide uppercase">Soon</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ user }: { user: Me['user'] }) {
  const router = useRouter();

  async function onSignOut() {
    await signOut();
    router.replace('/login');
    router.refresh();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon" className="rounded-full" aria-label="Account menu" />
        }
      >
        <Avatar className="size-8">
          <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
            {initials(user.name)}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 rounded-lg">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="font-normal text-foreground">
            <div className="truncate text-sm font-medium">{user.name}</div>
            <div className="truncate text-xs text-muted-foreground">{shownEmail(user.email)}</div>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onSignOut}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
