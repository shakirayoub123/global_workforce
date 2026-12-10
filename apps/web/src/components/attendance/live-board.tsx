'use client';

import type {
  AttendanceEvent,
  AttendanceLiveResponse,
  LiveStatus,
  LiveWorker,
} from '@workforce/validators';
import { Camera, ChevronDown, ChevronRight, Clock, MapPinOff, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const REFRESH_MS = 30_000;
/** Received this long after capture: it came from the phone's offline queue. */
const SENT_LATER_MS = 5 * 60_000;

type Filter = 'all' | LiveStatus | 'late' | 'outside' | 'review';

const STATUS: Record<LiveStatus, { label: string; className: string }> = {
  in: {
    label: 'On site',
    className: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-400',
  },
  out: { label: 'Checked out', className: 'bg-muted text-muted-foreground' },
  not_in: {
    label: 'Not in',
    className: 'bg-transparent text-muted-foreground border border-dashed',
  },
};

function hoursMinutes(minutes: number) {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

const matches = (w: LiveWorker, filter: Filter) =>
  filter === 'all' ||
  (filter === 'outside'
    ? w.outsideFence
    : filter === 'review'
      ? w.needsReview
      : filter === 'late'
        ? w.late || w.overdue
        : w.status === filter);

/**
 * Managers' live board (plan §6.3): who is in, who isn't, who is stuck outside a fence,
 * and events to review. Data comes from `GET /attendance/live`; refreshed every 30 s.
 */
export function LiveBoard({
  board,
  companyId,
  projects,
  projectId,
}: {
  board: AttendanceLiveResponse;
  companyId: string;
  projects: { id: string; name: string }[];
  projectId: string | null;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ title: string; url: string | null; error?: string } | null>(
    null,
  );

  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [router]);

  const time = (iso: string) =>
    new Intl.DateTimeFormat('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: board.timezone,
    }).format(new Date(iso));

  async function showSelfie(worker: LiveWorker, event: AttendanceEvent) {
    const title = `${worker.name} · ${event.type === 'check_in' ? 'in' : 'out'} at ${time(event.capturedAt)}`;
    setPhoto({ title, url: null });
    const { data, error } = await api.GET('/api/v1/attendance/events/{id}/selfie', {
      params: { header: { 'x-company-id': companyId }, path: { id: event.id } },
    });
    setPhoto({ title, url: data?.url ?? null, error: data ? undefined : error?.message });
  }

  const tiles: { key: Filter; label: string; value: number; tone?: string }[] = [
    { key: 'in', label: 'On site', value: board.counts.in },
    { key: 'out', label: 'Checked out', value: board.counts.out },
    { key: 'not_in', label: 'Not in yet', value: board.counts.notIn },
    {
      key: 'late',
      label: 'Late',
      value: board.counts.late,
      tone: board.counts.late ? 'text-orange-600 dark:text-orange-400' : undefined,
    },
    {
      key: 'outside',
      label: 'Outside fence',
      value: board.counts.outsideFence,
      tone: board.counts.outsideFence ? 'text-destructive' : undefined,
    },
    {
      key: 'review',
      label: 'To review',
      value: board.counts.needsReview,
      tone: board.counts.needsReview ? 'text-amber-600 dark:text-amber-400' : undefined,
    },
  ];
  const shown = board.workers.filter((w) => matches(w, filter));

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setFilter(filter === t.key ? 'all' : t.key)}
            aria-pressed={filter === t.key}
            className={cn(
              'rounded-xl border bg-card p-4 text-left transition hover:bg-muted/50',
              filter === t.key && 'ring-2 ring-primary',
            )}
          >
            <p className={cn('text-2xl font-semibold tabular-nums', t.tone)}>{t.value}</p>
            <p className="text-sm text-muted-foreground">{t.label}</p>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Project:</span>
        <ProjectChip href="/attendance" active={!projectId}>
          All
        </ProjectChip>
        {projects.map((p) => (
          <ProjectChip
            key={p.id}
            href={`/attendance?projectId=${p.id}`}
            active={projectId === p.id}
          >
            {p.name}
          </ProjectChip>
        ))}
        <span className="ml-auto text-xs text-muted-foreground">
          Updated {time(board.generatedAt)}
        </span>
      </div>

      <Card className="py-0">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead>Worker</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Where</TableHead>
                <TableHead>First in</TableHead>
                <TableHead>Last event</TableHead>
                <TableHead className="text-right">Worked</TableHead>
                <TableHead>Flags</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                    {board.workers.length === 0 ? 'No workers yet.' : 'Nobody matches this filter.'}
                  </TableCell>
                </TableRow>
              )}
              {shown.map((w) => {
                const expanded = open === w.id;
                const canExpand = w.events.length > 0 || w.refusals.length > 0;
                return (
                  <Fragment key={w.id}>
                    <TableRow
                      aria-expanded={canExpand ? expanded : undefined}
                      onClick={() => canExpand && setOpen(expanded ? null : w.id)}
                      className={cn(canExpand && 'cursor-pointer')}
                    >
                      <TableCell className="text-muted-foreground">
                        {canExpand &&
                          (expanded ? (
                            <ChevronDown className="size-4" />
                          ) : (
                            <ChevronRight className="size-4" />
                          ))}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{w.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {w.employeeCode ?? '—'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge className={STATUS[w.status].className}>
                          {STATUS[w.status].label}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {w.projectName ? (
                          <>
                            <div>{w.projectName}</div>
                            <div className="text-xs text-muted-foreground">{w.siteName}</div>
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {w.firstCheckInAt ? time(w.firstCheckInAt) : '—'}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {w.since ? time(w.since) : '—'}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {hoursMinutes(w.workedMinutes)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {w.late && (
                            <Badge className="gap-1 bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-400">
                              <Clock className="size-3" /> Late {w.lateMinutes} min
                            </Badge>
                          )}
                          {w.overdue && (
                            <Badge className="gap-1 bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-400">
                              <Clock className="size-3" /> Shift started
                            </Badge>
                          )}
                          {w.onLeave && (
                            <Badge className="bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-400">
                              {w.onLeave === 'half' ? 'Half-day leave' : 'On leave'}
                            </Badge>
                          )}
                          {w.outsideFence && (
                            <Badge className="gap-1 bg-destructive/10 text-destructive">
                              <MapPinOff className="size-3" /> Outside fence
                            </Badge>
                          )}
                          {w.needsReview && (
                            <Badge className="gap-1 bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400">
                              <ShieldAlert className="size-3" /> Review
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                    {expanded && (
                      <TableRow className="hover:bg-transparent">
                        <TableCell />
                        <TableCell colSpan={7} className="pb-4 whitespace-normal">
                          <Timeline
                            worker={w}
                            time={time}
                            onSelfie={(e) => void showSelfie(w, e)}
                          />
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={photo !== null} onOpenChange={(o) => !o && setPhoto(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Selfie</DialogTitle>
            <DialogDescription>{photo?.title}</DialogDescription>
          </DialogHeader>
          {photo?.error ? (
            <p className="text-sm text-destructive">{photo.error}</p>
          ) : photo?.url ? (
            // A short-lived signed URL; next/image would try to cache and resize it.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo.url} alt={photo.title} className="mx-auto max-h-[60vh] rounded-lg" />
          ) : (
            <p className="text-sm text-muted-foreground">Loading…</p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ProjectChip({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? 'page' : undefined}
      className={buttonVariants({
        size: 'sm',
        variant: active ? 'default' : 'outline',
        className: 'h-7 rounded-full',
      })}
    >
      {children}
    </Link>
  );
}

/** Today's events and refusals for one worker, in time order. */
function Timeline({
  worker,
  time,
  onSelfie,
}: {
  worker: LiveWorker;
  time: (iso: string) => string;
  onSelfie: (event: AttendanceEvent) => void;
}) {
  const rows = [
    ...worker.events.map((e) => ({ at: e.capturedAt, event: e, refusal: null })),
    ...worker.refusals.map((r) => ({ at: r.capturedAt, event: null, refusal: r })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <ol className="flex flex-col gap-1.5 text-sm">
      {rows.map(({ at, event, refusal }) => (
        <li key={event?.id ?? refusal!.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="w-16 font-mono text-muted-foreground tabular-nums">{time(at)}</span>
          {event ? (
            <>
              <span className="font-medium">{event.type === 'check_in' ? 'In' : 'Out'}</span>
              <span className="text-muted-foreground">
                {event.siteName ?? event.projectName}
                {event.distanceM > 0 && ` · ${event.distanceM} m from the fence`}
                {` · ±${Math.round(event.accuracyM)} m`}
              </span>
              {event.isMocked && (
                <Badge className="bg-destructive/10 text-destructive">Fake GPS</Badge>
              )}
              {!event.isMocked && event.needsReview && (
                <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400">
                  Low accuracy
                </Badge>
              )}
              {Date.parse(event.receivedAt) - Date.parse(event.capturedAt) > SENT_LATER_MS && (
                <Badge variant="outline">Sent later ({time(event.receivedAt)})</Badge>
              )}
              {event.hasSelfie && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-2"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelfie(event);
                  }}
                >
                  <Camera className="size-3.5" /> Photo
                </Button>
              )}
            </>
          ) : (
            <>
              <span className="font-medium text-destructive">
                Refused {refusal!.type === 'check_in' ? 'in' : 'out'}
              </span>
              <span className="text-muted-foreground">
                {refusal!.distanceM} m from {refusal!.siteName ?? refusal!.projectName} (allowed{' '}
                {refusal!.allowedM} m) · ±{Math.round(refusal!.accuracyM)} m
              </span>
            </>
          )}
        </li>
      ))}
    </ol>
  );
}
