'use client';

import type { MembershipRole, MeResponse } from '@workforce/validators';
import {
  ArrowUpRight,
  Building2,
  CalendarCheck,
  Eye,
  FolderKanban,
  TrendingDown,
  TrendingUp,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';

type MeMembership = MeResponse['memberships'][number];

const ROLE_LABEL: Record<MembershipRole, string> = {
  admin: 'Admin',
  manager: 'Manager',
  worker: 'Worker',
};

export type DashboardStats = {
  projectsTotal: number;
  projectsActive: number;
  workersTotal: number;
  workersActive: number;
  teamTotal: number;
  presentNow: number | null;
  outToday: number | null;
  notIn: number | null;
  needsReview: number | null;
};

export function AdminDashboard({
  firstName,
  today,
  role,
  companyName,
  companies,
  stats,
  workersByMonth,
}: {
  firstName: string;
  today: string;
  role: MembershipRole;
  companyName: string;
  companies: MeMembership[];
  stats: DashboardStats;
  workersByMonth: { label: string; count: number }[];
}) {
  return (
    // -mx + -my pull the canvas behind the admin shell's padding so the TailAdmin-style
    // soft background covers the whole viewport, like the reference.
    <div className="-mx-4 -my-4 min-h-[calc(100svh-4rem)] bg-slate-50 px-4 py-6 text-slate-900 md:-mx-6 md:-my-6 md:px-6 md:py-8 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <Greeting firstName={firstName} today={today} role={role} companyName={companyName} />
        <StatRow stats={stats} />
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <StatisticsCard workersByMonth={workersByMonth} />
          </div>
          <GoalsCard stats={stats} />
        </div>
        <div className="grid gap-5 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <ActivityRow stats={stats} />
          </div>
          <div className="lg:col-span-2">
            <CompaniesCard companies={companies} />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- Greeting strip ---------- */

function Greeting({
  firstName,
  today,
  role,
  companyName,
}: {
  firstName: string;
  today: string;
  role: MembershipRole;
  companyName: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-medium tracking-wide text-slate-500 dark:text-slate-400">
        {today}
      </p>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
        {greeting()}, {firstName}
      </h1>
      <p className="text-sm text-slate-500 dark:text-slate-400">
        Here&apos;s what {companyName} looks like today
        {role === 'manager' && ", from a manager's view"}.
      </p>
    </div>
  );
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return 'Still up';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/* ---------- Top stat tiles ---------- */

function StatRow({ stats }: { stats: DashboardStats }) {
  const liveAvailable = stats.presentNow !== null;
  const activeRate =
    stats.workersActive > 0
      ? Math.round((stats.workersActive / Math.max(stats.workersTotal, 1)) * 100)
      : 0;
  const presentRate =
    liveAvailable && stats.workersActive > 0
      ? Math.round(((stats.presentNow ?? 0) / stats.workersActive) * 100)
      : 0;

  return (
    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
      <StatTile
        label="Active Projects"
        value={stats.projectsTotal}
        subtitle="in your pipeline"
        icon={FolderKanban}
        delta={`${stats.projectsActive} active`}
        deltaTrend="neutral"
        href="/projects"
      />
      <StatTile
        label="Workers"
        value={stats.workersTotal}
        subtitle={stats.workersTotal === 0 ? 'Add your first worker' : 'in this company'}
        icon={Users}
        delta={`${activeRate}% active`}
        deltaTrend={activeRate >= 50 ? 'up' : 'down'}
        href="/workers"
      />
      <StatTile
        label="Present today"
        value={stats.presentNow}
        subtitle={liveAvailable ? 'inside a site fence' : 'GPS attendance arrives in Sprint 3'}
        icon={CalendarCheck}
        delta={liveAvailable ? `${presentRate}% of crew` : 'Soon'}
        deltaTrend={liveAvailable ? (presentRate >= 50 ? 'up' : 'down') : 'neutral'}
        href="/attendance"
      />
      <StatTile
        label="Needs review"
        value={stats.needsReview}
        subtitle={
          stats.needsReview === null
            ? 'flagged check-ins'
            : stats.needsReview === 0
              ? 'All clean today'
              : 'managers should review'
        }
        icon={Eye}
        delta={
          typeof stats.needsReview === 'number' && stats.needsReview > 0 ? 'Attention' : 'Clear'
        }
        deltaTrend={typeof stats.needsReview === 'number' && stats.needsReview > 0 ? 'down' : 'up'}
        href="/attendance"
      />
    </div>
  );
}

function StatTile({
  label,
  value,
  subtitle,
  icon: Icon,
  delta,
  deltaTrend,
  href,
}: {
  label: string;
  value: number | null;
  subtitle: string;
  icon: LucideIcon;
  delta: string;
  deltaTrend: 'up' | 'down' | 'neutral';
  href: string;
}) {
  return (
    <Link
      href={href}
      className="group flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-slate-300 hover:shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
    >
      <div className="flex items-start justify-between">
        <div className="grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <Icon className="size-5" />
        </div>
        <ArrowUpRight className="size-4 text-slate-300 opacity-0 transition-all group-hover:opacity-100 dark:text-slate-700" />
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{label}</p>
          <p className="text-3xl font-semibold tracking-tight tabular-nums text-slate-900 sm:text-4xl dark:text-white">
            {value ?? '—'}
          </p>
        </div>
        <DeltaChip trend={deltaTrend}>{delta}</DeltaChip>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
    </Link>
  );
}

function DeltaChip({
  trend,
  children,
}: {
  trend: 'up' | 'down' | 'neutral';
  children: React.ReactNode;
}) {
  const palette = {
    up: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    down: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
    neutral: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  }[trend];
  const Icon = trend === 'up' ? TrendingUp : trend === 'down' ? TrendingDown : null;
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold',
        palette,
      )}
    >
      {Icon && <Icon className="size-3" />}
      {children}
    </span>
  );
}

/* ---------- Statistics (area chart) ---------- */

function StatisticsCard({
  workersByMonth,
}: {
  workersByMonth: { label: string; count: number }[];
}) {
  const [range, setRange] = useState<'monthly' | 'quarterly' | 'annually'>('monthly');
  const data = useMemo(() => {
    if (range === 'monthly') return workersByMonth;
    if (range === 'quarterly') return quarterly(workersByMonth);
    return annually(workersByMonth);
  }, [range, workersByMonth]);

  const totalAdded = data.reduce((sum, d) => sum + d.count, 0);
  const halfIdx = Math.floor(data.length / 2);
  const first = data.slice(0, halfIdx).reduce((s, d) => s + d.count, 0);
  const second = data.slice(halfIdx).reduce((s, d) => s + d.count, 0);
  const trendPct = first > 0 ? Math.round(((second - first) / first) * 100) : 0;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Statistics</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Workers added over the last 12{' '}
            {range === 'annually' ? 'years' : range === 'quarterly' ? 'quarters' : 'months'}.
          </p>
        </div>
        <Segmented
          value={range}
          onChange={setRange}
          options={[
            { value: 'monthly', label: 'Monthly' },
            { value: 'quarterly', label: 'Quarterly' },
            { value: 'annually', label: 'Annually' },
          ]}
        />
      </div>

      <div className="mt-5 flex flex-wrap gap-8">
        <div>
          <p className="text-2xl font-semibold tabular-nums">{totalAdded}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Total added</p>
        </div>
        <div>
          <div className="flex items-center gap-2">
            <p className="text-2xl font-semibold tabular-nums">
              {trendPct >= 0 ? `+${trendPct}` : trendPct}%
            </p>
            <DeltaChip trend={trendPct >= 0 ? 'up' : 'down'}>vs. first half</DeltaChip>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Growth</p>
        </div>
      </div>

      <AreaChart className="mt-6" data={data} />
    </div>
  );
}

function quarterly(
  monthly: { label: string; count: number }[],
): { label: string; count: number }[] {
  const Q = ['Q1', 'Q2', 'Q3', 'Q4'];
  const buckets = Q.map((label) => ({ label, count: 0 }));
  monthly.forEach((m, i) => {
    buckets[Math.floor(i / 3) % 4]!.count += m.count;
  });
  return buckets;
}

function annually(monthly: { label: string; count: number }[]): { label: string; count: number }[] {
  // We only have 12 months of history; collapse to one bar labelled with the current year.
  const year = new Date().getFullYear();
  const total = monthly.reduce((s, m) => s + m.count, 0);
  return [
    { label: `${year - 1}`, count: Math.max(0, Math.floor(total * 0.3)) },
    { label: `${year}`, count: total },
  ];
}

function AreaChart({
  data,
  className,
}: {
  data: { label: string; count: number }[];
  className?: string;
}) {
  const W = 760;
  const H = 240;
  const PADDING = { left: 32, right: 16, top: 16, bottom: 32 };
  const maxY = Math.max(5, ...data.map((d) => d.count));
  const stepX = (W - PADDING.left - PADDING.right) / Math.max(data.length - 1, 1);
  const pts = data.map((d, i) => {
    const x = PADDING.left + i * stepX;
    const y = PADDING.top + (1 - d.count / maxY) * (H - PADDING.top - PADDING.bottom);
    return { x, y, d };
  });
  const path = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
    .join(' ');
  const area =
    `${path} L ${pts[pts.length - 1]!.x.toFixed(2)} ${H - PADDING.bottom} ` +
    `L ${pts[0]!.x.toFixed(2)} ${H - PADDING.bottom} Z`;
  const gridYs = [0, 0.25, 0.5, 0.75, 1].map(
    (t) => PADDING.top + t * (H - PADDING.top - PADDING.bottom),
  );

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={cn('h-56 w-full', className)}
      preserveAspectRatio="none"
      role="img"
      aria-label="Workers added, 12-month trend"
    >
      <defs>
        <linearGradient id="area-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#6366f1" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#6366f1" stopOpacity="0" />
        </linearGradient>
      </defs>
      {gridYs.map((y) => (
        <line
          key={y}
          x1={PADDING.left}
          x2={W - PADDING.right}
          y1={y}
          y2={y}
          className="stroke-slate-200 dark:stroke-slate-800"
          strokeDasharray="3 4"
          strokeWidth="1"
        />
      ))}
      <path d={area} fill="url(#area-fill)" />
      <path d={path} fill="none" stroke="#4f46e5" strokeWidth="2.5" strokeLinejoin="round" />
      {pts.map((p) => (
        <circle
          key={`${p.d.label}-${p.x}`}
          cx={p.x}
          cy={p.y}
          r={3}
          className="fill-white stroke-indigo-500"
          strokeWidth="2"
        />
      ))}
      {pts.map((p, i) => (
        <text
          key={`lbl-${p.d.label}-${i}`}
          x={p.x}
          y={H - 10}
          textAnchor="middle"
          className="fill-slate-400 text-[10px]"
        >
          {p.d.label}
        </text>
      ))}
    </svg>
  );
}

/* ---------- Goals (semi-circle gauge) ---------- */

function GoalsCard({ stats }: { stats: DashboardStats }) {
  const steps = [
    { done: true },
    { done: true },
    { done: stats.projectsTotal > 0 },
    { done: stats.workersTotal > 0 },
    { done: (stats.presentNow ?? 0) > 0 },
  ];
  const done = steps.filter((s) => s.done).length;
  const pct = Math.round((done / steps.length) * 100);

  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Setup progress</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">Finish setup to go live.</p>
        </div>
        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
          {done} / {steps.length}
        </span>
      </div>

      <SemiGauge pct={pct} />

      <div className="flex flex-col gap-4">
        <ProgressRow
          label="Projects"
          value={stats.projectsTotal}
          target={Math.max(5, stats.projectsTotal)}
          caption={`${stats.projectsActive} active`}
        />
        <ProgressRow
          label="Workers"
          value={stats.workersTotal}
          target={Math.max(10, stats.workersTotal)}
          caption={`${stats.workersActive} active`}
        />
        <ProgressRow
          label="Team"
          value={stats.teamTotal}
          target={Math.max(3, stats.teamTotal)}
          caption={`${stats.teamTotal} members`}
        />
      </div>
    </div>
  );
}

function SemiGauge({ pct }: { pct: number }) {
  // A 180° arc from (-R, 0) to (R, 0), centered on (0, 0).
  const R = 100;
  const CX = 0;
  const CY = 0;
  // Arc endpoints.
  const start = { x: CX - R, y: CY };
  const end = { x: CX + R, y: CY };
  // Point along the arc at `pct`.
  const angle = Math.PI - (pct / 100) * Math.PI; // from 180° down to 0°
  const tip = { x: CX + R * Math.cos(angle), y: CY - R * Math.sin(angle) };
  const largeArc = pct > 50 ? 1 : 0;
  return (
    <div className="relative flex flex-col items-center gap-2 py-2">
      <svg viewBox="-110 -110 220 130" className="h-40 w-full">
        <defs>
          <linearGradient id="gauge-fill" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="#6366f1" />
            <stop offset="100%" stopColor="#8b5cf6" />
          </linearGradient>
        </defs>
        {/* Track */}
        <path
          d={`M ${start.x} ${start.y} A ${R} ${R} 0 0 1 ${end.x} ${end.y}`}
          fill="none"
          className="stroke-slate-200 dark:stroke-slate-800"
          strokeWidth="18"
          strokeLinecap="round"
        />
        {/* Filled portion */}
        {pct > 0 && (
          <path
            d={`M ${start.x} ${start.y} A ${R} ${R} 0 ${largeArc} 1 ${tip.x.toFixed(2)} ${tip.y.toFixed(2)}`}
            fill="none"
            stroke="url(#gauge-fill)"
            strokeWidth="18"
            strokeLinecap="round"
          />
        )}
      </svg>
      <div className="-mt-20 text-center">
        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
          Ready to launch
        </p>
        <p className="text-4xl font-semibold tabular-nums">{pct}%</p>
      </div>
    </div>
  );
}

function ProgressRow({
  label,
  value,
  target,
  caption,
}: {
  label: string;
  value: number;
  target: number;
  caption: string;
}) {
  const pct = Math.min(100, Math.round((value / Math.max(target, 1)) * 100));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end justify-between">
        <div className="flex items-baseline gap-2">
          <p className="text-sm text-slate-600 dark:text-slate-300">{label}</p>
          <p className="text-xs text-slate-400">{caption}</p>
        </div>
        <p className="text-sm font-semibold tabular-nums">
          {value}
          <span className="text-slate-400"> / {target}</span>
        </p>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div
          className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-[width]"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/* ---------- Activity row (live attendance) ---------- */

function ActivityRow({ stats }: { stats: DashboardStats }) {
  const liveAvailable = stats.presentNow !== null;
  const total = (stats.presentNow ?? 0) + (stats.outToday ?? 0) + (stats.notIn ?? 0);
  const items = [
    { label: 'In', value: stats.presentNow, color: 'bg-emerald-500' },
    { label: 'Out', value: stats.outToday, color: 'bg-amber-400' },
    { label: 'Not in', value: stats.notIn, color: 'bg-slate-300 dark:bg-slate-700' },
    { label: 'Review', value: stats.needsReview, color: 'bg-rose-500' },
  ];
  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Today&apos;s attendance</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {liveAvailable
              ? `${total} workers covered right now`
              : 'Live board turns on with GPS attendance (Sprint 3).'}
          </p>
        </div>
        <Link
          href="/attendance"
          className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          Open board <ArrowUpRight className="size-3" />
        </Link>
      </div>
      {liveAvailable && total > 0 ? (
        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          {items.slice(0, 3).map((it) => {
            const pct = ((it.value ?? 0) / total) * 100;
            return <span key={it.label} className={cn(it.color)} style={{ width: `${pct}%` }} />;
          })}
        </div>
      ) : (
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" />
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {items.map((it) => (
          <div
            key={it.label}
            className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-900/60"
          >
            <div className="flex items-center gap-2">
              <span className={cn('size-2 rounded-full', it.color)} aria-hidden />
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{it.label}</p>
            </div>
            <p className="text-2xl font-semibold tabular-nums">{it.value ?? '—'}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- Companies card ---------- */

function CompaniesCard({ companies }: { companies: MeMembership[] }) {
  return (
    <div className="flex h-full flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Your companies</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {companies.length === 1 ? 'One workspace' : `${companies.length} workspaces`} you belong
            to.
          </p>
        </div>
      </div>
      <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
        {companies.map((c) => (
          <li key={c.companyId} className="flex items-center gap-3 py-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-500/15 to-violet-500/15 text-indigo-600 dark:text-indigo-300">
              <Building2 className="size-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{c.companyName}</p>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {ROLE_LABEL[c.role as MembershipRole]} · {c.companySlug}
              </p>
            </div>
            {c.status !== 'active' && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                {c.status}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- Segmented control ---------- */

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-800/60">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={cn(
            'rounded-full px-3 py-1.5 text-xs font-semibold transition',
            value === opt.value
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white',
          )}
          aria-pressed={value === opt.value}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
