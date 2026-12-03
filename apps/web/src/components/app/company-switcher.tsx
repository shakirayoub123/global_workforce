'use client';

import { Building2, Check, ChevronsUpDown, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';
import type { CurrentMembership, Me } from '@/lib/api-server';
import { rememberCompany } from '@/lib/current-company';

const ROLE_LABEL = { admin: 'Admin', manager: 'Manager', worker: 'Worker' } as const;

const STATUS_LABEL = { invited: 'Invited', disabled: 'Access removed' } as const;

/** Top of the sidebar: the current company, switching between companies, and creating another. */
export function CompanySwitcher({
  memberships,
  current,
}: {
  memberships: Me['memberships'];
  current: CurrentMembership;
}) {
  const { isMobile } = useSidebar();
  const router = useRouter();

  function switchTo(companyId: string) {
    if (companyId === current.companyId) return;
    rememberCompany(companyId);
    router.push('/dashboard');
    router.refresh();
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                className="data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
              />
            }
          >
            <div className="flex aspect-square size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Building2 className="size-5" />
            </div>
            <div className="grid flex-1 text-left leading-tight">
              <span className="truncate font-semibold tracking-tight">{current.companyName}</span>
              <span className="truncate text-xs text-muted-foreground">
                {ROLE_LABEL[current.role]}
              </span>
            </div>
            <ChevronsUpDown className="ml-auto size-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="min-w-60 rounded-lg"
            align="start"
            side={isMobile ? 'bottom' : 'right'}
            sideOffset={4}
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel>Companies</DropdownMenuLabel>
              {memberships.length === 0 && (
                <DropdownMenuItem disabled className="p-2">
                  You&apos;re not in a company yet
                </DropdownMenuItem>
              )}
              {memberships.map((m) => (
                <DropdownMenuItem
                  key={m.companyId}
                  className="gap-2 p-2"
                  disabled={m.status !== 'active'}
                  onClick={() => switchTo(m.companyId)}
                >
                  <div className="flex size-6 items-center justify-center rounded-md border">
                    <Building2 className="size-3.5" />
                  </div>
                  <div className="grid flex-1 leading-tight">
                    <span className="truncate text-sm font-medium">{m.companyName}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {m.status === 'active' ? ROLE_LABEL[m.role] : STATUS_LABEL[m.status]}
                    </span>
                  </div>
                  {m.companyId === current.companyId && <Check className="size-4" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2 p-2" render={<Link href="/onboarding" />}>
              <div className="flex size-6 items-center justify-center rounded-md border bg-transparent">
                <Plus className="size-3.5" />
              </div>
              <span className="flex-1">Create company</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
