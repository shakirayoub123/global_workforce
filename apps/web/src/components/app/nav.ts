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

/** Company staff; workers see only their own things (dashboard, attendance, leave). */
const STAFF: MembershipRole[] = ['admin', 'manager'];

/** Sidebar menu (plan §8), grouped like OrbynAdmin's navigation. */
export const navGroups: NavGroup[] = [
  {
    label: 'Overview',
    items: [{ title: 'Dashboard', icon: LayoutDashboard, url: '/dashboard' }],
  },
  {
    label: 'Workforce',
    items: [
      { title: 'Projects', icon: FolderKanban, url: '/projects', roles: STAFF },
      { title: 'Workers', icon: Users, url: '/workers', roles: STAFF },
      // Workers check in from their own home screen (/worker); this is the managers' board.
      { title: 'Attendance', icon: CalendarCheck, url: '/attendance', roles: STAFF },
      // Staff approve here; workers are sent on to their own screen (/worker/leave).
      { title: 'Leave', icon: CalendarDays, url: '/leave' },
    ],
  },
  {
    label: 'Operations',
    items: [
      { title: 'Inventory', icon: Package, roles: STAFF },
      { title: 'Payroll', icon: Wallet, roles: STAFF },
    ],
  },
  {
    label: 'Company',
    items: [
      { title: 'Team', icon: UsersRound, url: '/team', roles: STAFF },
      { title: 'Settings', icon: Settings, url: '/settings', roles: STAFF },
    ],
  },
];
