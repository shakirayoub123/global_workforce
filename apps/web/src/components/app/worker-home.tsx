'use client';

import type { MyAttendanceResponse } from '@workforce/validators';
import {
  CalendarDays,
  ClipboardList,
  LogOut,
  MoreHorizontal,
  ReceiptText,
  TimerReset,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { ServiceWorker } from '@/components/app/service-worker';
import { CheckInCard } from '@/components/attendance/check-in-card';
import { signOut } from '@/lib/auth-client';
import { cn } from '@/lib/utils';

/**
 * Worker home — "Night Shift" theme. Dark-only canvas, electric lime accent,
 * bento layout. The shell is bare (plan §8); every tile keeps its sprint badge
 * until the sprint that ships the feature behind it.
 */
export function WorkerHome({
  firstName,
  companyName,
  companyId,
  userId,
  employeeCode,
  today,
  attendance,
  workedMinutesToday,
  leaveDaysLeft,
  openTasks,
}: {
  firstName: string;
  companyName: string;
  companyId: string;
  userId: string;
  employeeCode: string | null;
  today: string;
  attendance: MyAttendanceResponse | null;
  workedMinutesToday: number;
  /** Leave days left this year (types with a limit), or null if unknown. */
  leaveDaysLeft: number | null;
  /** Tasks assigned and not done, or null if unknown. */
  openTasks: number | null;
}) {
  const now = new Date();
  const [, day, month] = today.split(' ');
  const weekday = now
    .toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'Asia/Kolkata' })
    .toUpperCase();

  return (
    <div className="min-h-svh bg-[#0a0a0b] text-neutral-50 antialiased">
      <div className="mx-auto flex max-w-2xl flex-col gap-7 px-4 pt-6 pb-28 sm:px-6 sm:pt-8">
        <TopBar firstName={firstName} />
        <HeroStatus
          weekday={weekday}
          day={day ?? ''}
          month={month ?? ''}
          companyName={companyName}
          employeeCode={employeeCode}
          state={attendance?.state ?? null}
        >
          {attendance ? (
            <CheckInCard attendance={attendance} companyId={companyId} userId={userId} />
          ) : (
            <p className="text-sm text-red-300">Could not load attendance. Pull to refresh.</p>
          )}
        </HeroStatus>
        <BentoGrid
          workedMinutesToday={workedMinutesToday}
          leaveDaysLeft={leaveDaysLeft}
          openTasks={openTasks}
        />
        <WeekStrip now={now} />
        <SignOut firstName={firstName} />
      </div>
      <ServiceWorker />
    </div>
  );
}

function TopBar({ firstName }: { firstName: string }) {
  return (
    <header className="flex items-center justify-between">
      <div className="flex items-center gap-2.5">
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-lime-300/60" />
          <span className="relative inline-flex size-2.5 rounded-full bg-lime-300" />
        </span>
        <span className="text-sm font-medium tracking-tight text-neutral-100">{firstName}</span>
      </div>
      <button
        type="button"
        aria-label="Options"
        className="grid size-9 place-items-center rounded-full border border-white/5 bg-white/5 text-neutral-400 transition hover:bg-white/10 hover:text-neutral-100 active:scale-95"
      >
        <MoreHorizontal className="size-4" />
      </button>
    </header>
  );
}

function HeroStatus({
  weekday,
  day,
  month,
  companyName,
  employeeCode,
  state,
  children,
}: {
  weekday: string;
  day: string;
  month: string;
  companyName: string;
  employeeCode: string | null;
  state: MyAttendanceResponse['state'] | null;
  children: ReactNode;
}) {
  const headline =
    state === 'checked_in'
      ? { tag: 'ON SITE', title: 'You are checked in.' }
      : state === 'checked_out'
        ? { tag: 'DONE FOR NOW', title: 'You are checked out.' }
        : { tag: 'READY TO CLOCK IN', title: 'Check in at the site.' };
  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-6">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.2em] text-neutral-500">{weekday}</p>
          <p className="mt-1 flex items-baseline gap-2 text-5xl font-semibold tracking-tight text-neutral-50 sm:text-6xl">
            {day}
            <span className="text-2xl font-medium text-neutral-500 sm:text-3xl">{month}</span>
          </p>
        </div>
        <div className="hidden text-right sm:block">
          <p className="text-[11px] font-semibold tracking-[0.2em] text-neutral-500">
            SIGNED IN AS
          </p>
          <p className="mt-1 font-mono text-sm text-neutral-300">{employeeCode ?? 'Staff'}</p>
          <p className="text-xs text-neutral-500">{companyName}</p>
        </div>
      </div>

      <div className="group relative overflow-hidden rounded-3xl border border-white/5 bg-[#111113] p-5 sm:p-6">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-24 size-64 rounded-full bg-lime-400/10 blur-3xl"
        />
        <div className="relative flex flex-col gap-5">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-lime-300">
            <span className="size-1.5 rounded-full bg-lime-300" />
            {headline.tag}
          </div>

          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{headline.title}</h1>
            <p className="text-sm text-neutral-400">
              {employeeCode ? (
                <>
                  <span className="font-mono text-neutral-300">{employeeCode}</span>
                  <span className="mx-2 text-neutral-600">·</span>
                </>
              ) : null}
              <span>{companyName}</span>
            </p>
          </div>

          {children}
        </div>
      </div>
    </section>
  );
}

type Tile = {
  title: string;
  icon: LucideIcon;
  value: string;
  caption: string;
  sprint: string;
  href?: string;
};

const TILES: Tile[] = [
  {
    title: 'Timesheet',
    icon: TimerReset,
    value: '00:00',
    caption: 'Hours this week',
    sprint: 'S3',
  },
  { title: 'Tasks', icon: ClipboardList, value: '0', caption: 'Assigned to you', sprint: 'S5' },
  { title: 'Leave', icon: CalendarDays, value: '0', caption: 'Days this year', sprint: 'S4' },
  { title: 'Payslips', icon: ReceiptText, value: '—', caption: 'Latest pay run', sprint: 'S8' },
];

function BentoGrid({
  workedMinutesToday,
  leaveDaysLeft,
  openTasks,
}: {
  workedMinutesToday: number;
  leaveDaysLeft: number | null;
  openTasks: number | null;
}) {
  const hours = Math.floor(workedMinutesToday / 60);
  const minutes = String(workedMinutesToday % 60).padStart(2, '0');
  const tiles: Tile[] = [
    {
      ...TILES[0]!,
      value: `${hours}:${minutes}`,
      caption: 'Worked today · see your days',
      sprint: '',
      href: '/worker/attendance',
    },
    {
      ...TILES[1]!,
      value: openTasks === null ? '—' : String(openTasks),
      caption: 'Open · assigned to you',
      sprint: '',
      href: '/worker/tasks',
    },
    {
      ...TILES[2]!,
      value: leaveDaysLeft === null ? '—' : String(leaveDaysLeft),
      caption: 'Days left · ask for leave',
      sprint: '',
      href: '/worker/leave',
    },
    TILES[3]!,
  ];
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-end justify-between px-1">
        <h2 className="text-[11px] font-semibold tracking-[0.2em] text-neutral-500">SHORTCUTS</h2>
        <span className="text-[11px] text-neutral-600">More unlock each sprint</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {tiles.map((t) => (
          <BentoTile key={t.title} {...t} />
        ))}
      </div>
    </section>
  );
}

function BentoTile({ title, icon: Icon, value, caption, sprint, href }: Tile) {
  const className =
    'relative flex flex-col justify-between gap-4 overflow-hidden rounded-2xl border border-white/5 bg-[#111113] p-4 sm:p-5';
  const body = (
    <TileBody title={title} icon={Icon} value={value} caption={caption} sprint={sprint} />
  );
  return href ? (
    <Link href={href} className={cn(className, 'transition hover:bg-[#151518]')}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

function TileBody({ title, icon: Icon, value, caption, sprint }: Tile) {
  return (
    <>
      <div className="flex items-start justify-between">
        <div className="grid size-10 place-items-center rounded-xl bg-white/5 text-neutral-300">
          <Icon className="size-5" strokeWidth={1.75} />
        </div>
        {sprint && (
          <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-neutral-400">
            {sprint}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <p className="font-mono text-2xl font-semibold tracking-tight text-neutral-200 tabular-nums sm:text-3xl">
          {value}
        </p>
        <p className="text-sm font-semibold text-neutral-200">{title}</p>
        <p className="text-xs text-neutral-500">{caption}</p>
      </div>
    </>
  );
}

function WeekStrip({ now }: { now: Date }) {
  const start = new Date(now);
  start.setDate(now.getDate() - 2);
  const days = Array.from({ length: 5 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
  const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-end justify-between px-1">
        <h2 className="text-[11px] font-semibold tracking-[0.2em] text-neutral-500">THIS WEEK</h2>
        <span className="text-[11px] text-neutral-600">Day-by-day view comes with S4</span>
      </div>
      <div className="flex items-stretch gap-2">
        {days.map((d) => {
          const isToday = sameDay(d, now);
          const isPast = d < now && !isToday;
          return (
            <div
              key={d.toISOString()}
              className={cn(
                'relative flex flex-1 flex-col items-center justify-center gap-1 rounded-2xl border px-2 py-3 transition',
                isToday
                  ? 'border-lime-300/40 bg-lime-300 text-neutral-950 shadow-[0_8px_30px_-10px_theme(colors.lime.400/60%)]'
                  : 'border-white/5 bg-[#111113] text-neutral-400',
              )}
            >
              <span className="text-[10px] font-semibold tracking-wider">{DOW[d.getDay()]}</span>
              <span
                className={cn('text-xl font-semibold tabular-nums', !isToday && 'text-neutral-200')}
              >
                {d.getDate()}
              </span>
              {isPast && <span className="mt-0.5 size-1 rounded-full bg-neutral-700" aria-hidden />}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function SignOut({ firstName }: { firstName: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function onSignOut() {
    setPending(true);
    try {
      await signOut();
      // Drop cached pages so the next person on a shared phone never sees this worker's data.
      // The offline queue stays: it is tagged with this user and only their next sign-in sends it.
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(
          keys.filter((k) => k.startsWith('wf-pages')).map((k) => caches.delete(k)),
        );
      }
      router.replace('/login');
      router.refresh();
    } catch {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      onClick={onSignOut}
      disabled={pending}
      className="mt-2 inline-flex items-center justify-center gap-2 self-stretch rounded-2xl border border-white/5 bg-white/5 py-4 text-sm font-semibold text-neutral-300 transition hover:bg-white/10 hover:text-neutral-100 active:scale-[0.99] disabled:opacity-60"
    >
      <LogOut className="size-4" />
      {pending ? 'Signing out…' : `Sign out ${firstName}`}
    </button>
  );
}
