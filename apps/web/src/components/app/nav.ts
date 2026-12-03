import type { MembershipRole } from '@workforce/validators';
import {
  CalendarCheck,
  CalendarDays,
  FolderKanban,
  LayoutDashboard,
  Package,
  Settings,
  Users,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export type NavItem = {
  title: string;
  icon: LucideIcon;
  /** Omitted while the module isn't built yet: shown as "Soon", not linked. */
  url?: string;
  /** Only these roles see the item (default: everyone). The API enforces access too. */
  roles?: MembershipRole[];
};

export type NavGroup = { label: string; items: NavItem[] };

/** Sidebar menu (plan §8), grouped like OrbynAdmin's navigation. */
export const navGroups: NavGroup[] = [
  {
    label: 'Overview',
    items: [{ title: 'Dashboard', icon: LayoutDashboard, url: '/dashboard' }],
  },
  {
    label: 'Workforce',
    items: [
      { title: 'Projects', icon: FolderKanban },
      { title: 'Workers', icon: Users },
      { title: 'Attendance', icon: CalendarCheck },
      { title: 'Leave', icon: CalendarDays },
    ],
  },
  {
    label: 'Operations',
    items: [
      { title: 'Inventory', icon: Package },
      { title: 'Payroll', icon: Wallet },
    ],
  },
  {
    label: 'Company',
    items: [
      { title: 'Team', icon: UsersRound, url: '/team', roles: ['admin', 'manager'] },
      { title: 'Settings', icon: Settings },
    ],
  },
];
