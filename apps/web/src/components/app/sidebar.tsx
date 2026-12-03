'use client';

import {
  CalendarCheck,
  CalendarDays,
  FolderKanban,
  LayoutDashboard,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type NavItem = { label: string; icon: LucideIcon; href?: string };

/** Sidebar from plan §8. Items without `href` arrive in later sprints. */
const NAV: NavItem[] = [
  { label: 'Dashboard', icon: LayoutDashboard, href: '/dashboard' },
  { label: 'Projects', icon: FolderKanban },
  { label: 'Workers', icon: Users },
  { label: 'Attendance', icon: CalendarCheck },
  { label: 'Leave', icon: CalendarDays },
  { label: 'Inventory', icon: Package },
  { label: 'Payroll', icon: Wallet },
  { label: 'Settings', icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <aside
      className={cn(
        'sticky top-0 flex h-screen shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground transition-[width]',
        // Icons only on small screens and when collapsed.
        collapsed ? 'w-14' : 'w-14 md:w-56',
      )}
    >
      <div className="flex h-14 items-center gap-2 border-b px-3">
        <span
          className={cn(
            'flex-1 truncate font-semibold tracking-tight',
            collapsed ? 'hidden' : 'hidden md:block',
          )}
        >
          Workforce
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          className="hidden md:inline-flex"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </Button>
      </div>

      <nav className="flex flex-1 flex-col gap-1 p-2">
        {NAV.map(({ label, icon: Icon, href }) => {
          const showLabel = collapsed ? 'hidden' : 'hidden md:inline';
          const base =
            'flex h-9 items-center gap-3 rounded-md px-2.5 text-sm [&_svg]:size-4 [&_svg]:shrink-0';
          if (!href) {
            return (
              <span
                key={label}
                title={`${label} (coming soon)`}
                aria-disabled="true"
                className={cn(base, 'cursor-not-allowed text-muted-foreground/60')}
              >
                <Icon />
                <span className={cn('flex-1', showLabel)}>{label}</span>
                <span className={cn('text-[10px] uppercase tracking-wide', showLabel)}>Soon</span>
              </span>
            );
          }
          const active = pathname === href;
          return (
            <Link
              key={label}
              href={href}
              title={label}
              aria-current={active ? 'page' : undefined}
              className={cn(
                base,
                active
                  ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                  : 'hover:bg-sidebar-accent/60',
              )}
            >
              <Icon />
              <span className={showLabel}>{label}</span>
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
