'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';
import type { CurrentMembership, Me } from '@/lib/api-server';
import { CompanySwitcher } from './company-switcher';
import { navGroups, type NavItem } from './nav';
import { NavUser } from './nav-user';

/** App sidebar, laid out like OrbynAdmin: company switcher, grouped menu, user menu. */
export function AppSidebar({ me, current }: { me: Me; current: CurrentMembership }) {
  const pathname = usePathname();

  return (
    <Sidebar collapsible="icon" variant="inset">
      <SidebarHeader>
        <CompanySwitcher memberships={me.memberships} current={current} />
      </SidebarHeader>

      <SidebarContent className="overscroll-contain">
        {navGroups.map((group) => {
          const items = group.items.filter(
            (item) => !item.roles || item.roles.includes(current.role),
          );
          if (items.length === 0) return null;
          return (
            <SidebarGroup key={group.label}>
              <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
              <SidebarMenu>
                {items.map((item) => (
                  <NavEntry key={item.title} item={item} pathname={pathname} />
                ))}
              </SidebarMenu>
            </SidebarGroup>
          );
        })}
      </SidebarContent>

      <SidebarFooter>
        <NavUser user={me.user} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function NavEntry({ item, pathname }: { item: NavItem; pathname: string }) {
  const { setOpenMobile } = useSidebar();
  const Icon = item.icon;

  if (!item.url) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton aria-disabled tooltip={`${item.title} (soon)`}>
          <Icon />
          <span>{item.title}</span>
        </SidebarMenuButton>
        <SidebarMenuBadge className="text-[10px] tracking-wide text-muted-foreground uppercase">
          Soon
        </SidebarMenuBadge>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={pathname === item.url || pathname.startsWith(`${item.url}/`)}
        tooltip={item.title}
        render={<Link href={item.url} onClick={() => setOpenMobile(false)} />}
      >
        <Icon />
        <span>{item.title}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
