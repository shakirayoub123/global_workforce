import { Building2, CalendarCheck, MapPin, Wallet } from 'lucide-react';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/theme-toggle';
import { getMe } from '@/lib/api-server';

const FEATURES = [
  { icon: MapPin, text: 'GPS check-in inside each site’s geofence' },
  { icon: CalendarCheck, text: 'Attendance, shifts and leave approvals' },
  { icon: Wallet, text: 'Payroll and payslips from real attendance' },
];

/** Split-screen sign-in layout (after OrbynAdmin, MIT): form left, brand panel right. */
export default async function AuthLayout({ children }: Readonly<{ children: ReactNode }>) {
  // Already signed in? Go to the dashboard. If the API is down, still show the form.
  const me = await getMe().catch(() => null);
  if (me) redirect('/dashboard');

  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="flex flex-col gap-4 p-6 md:p-10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Building2 className="size-5" />
            </div>
            Workforce
          </div>
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-sm">{children}</div>
        </div>
      </div>

      <div className="relative hidden overflow-hidden bg-zinc-950 lg:block">
        <div
          className="absolute inset-0 opacity-90"
          style={{
            background:
              'radial-gradient(120% 120% at 100% 0%, var(--chart-1) 0%, transparent 45%), radial-gradient(120% 120% at 0% 100%, var(--chart-5) 0%, transparent 45%)',
          }}
        />
        <div className="absolute inset-0 [background-image:linear-gradient(to_right,white_1px,transparent_1px),linear-gradient(to_bottom,white_1px,transparent_1px)] [background-size:44px_44px] opacity-[0.15]" />
        <div className="relative flex h-full flex-col justify-end gap-8 p-12 text-white">
          <p className="max-w-md text-2xl leading-snug font-medium tracking-tight">
            Run every site, crew and payroll from one place.
          </p>
          <ul className="flex flex-col gap-3 border-t border-white/15 pt-6 text-sm text-white/80">
            {FEATURES.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3">
                <Icon className="size-4 shrink-0 text-white" />
                {text}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
