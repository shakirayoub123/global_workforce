'use client';

import type {
  AttendanceProject,
  AttendanceRequest,
  MyAttendanceResponse,
} from '@workforce/validators';
import { Loader2, LogIn, LogOut, MapPin, RotateCcw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { distanceToSiteM, formatMetres } from '@/lib/geo';
import { cn } from '@/lib/utils';

type Action = 'check-in' | 'check-out';
type Phase = 'idle' | 'locating' | 'sending';
type Notice = { kind: 'ok' | 'error'; text: string };

/** An event that may or may not have reached the server; resent as-is so it counts once. */
type Unsent = { action: Action; body: AttendanceRequest };

function locate(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('This phone cannot share its location.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      resolve,
      (err) => {
        reject(
          new Error(
            err.code === err.PERMISSION_DENIED
              ? 'Allow location access for this site, then try again.'
              : 'Could not get your location. Move to open sky and try again.',
          ),
        );
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  });
}

/** Nearest site of a project to a point, for the "You're inside the site" line. */
function nearestSite(project: AttendanceProject, lng: number, lat: number) {
  let best: { name: string; distanceM: number } | null = null;
  for (const site of project.sites) {
    const d = distanceToSiteM(site, [lng, lat]);
    if (d !== null && (!best || d < best.distanceM)) best = { name: site.name, distanceM: d };
  }
  return best;
}

/**
 * The big Check in / Check out button (plan §7, worker screen). The phone's position
 * is only a hint shown to the worker: the API decides inside or outside the fence.
 */
export function CheckInCard({
  attendance,
  companyId,
}: {
  attendance: MyAttendanceResponse;
  companyId: string;
}) {
  const router = useRouter();
  const checkedIn = attendance.state === 'checked_in';
  const action: Action = checkedIn ? 'check-out' : 'check-in';
  const projects = attendance.projects;
  const [projectId, setProjectId] = useState<string | null>(
    attendance.openProjectId ?? projects[0]?.id ?? null,
  );
  const [phase, setPhase] = useState<Phase>('idle');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [fixLine, setFixLine] = useState<string | null>(null);
  const unsent = useRef<Unsent | null>(null);
  const [hasUnsent, setHasUnsent] = useState(false);

  const time = (iso: string) =>
    new Intl.DateTimeFormat('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: attendance.timezone,
    }).format(new Date(iso));

  async function send(item: Unsent) {
    setPhase('sending');
    const init = { params: { header: { 'x-company-id': companyId } }, body: item.body };
    let result;
    try {
      result =
        item.action === 'check-in'
          ? await api.POST('/api/v1/attendance/check-in', init)
          : await api.POST('/api/v1/attendance/check-out', init);
    } catch {
      // No answer: it may or may not have been saved. Keep it and resend the same event.
      unsent.current = item;
      setHasUnsent(true);
      setNotice({ kind: 'error', text: 'No network. Tap Try again — it will only count once.' });
      setPhase('idle');
      return;
    }
    unsent.current = null;
    setHasUnsent(false);
    setPhase('idle');
    if (result.data) {
      const e = result.data;
      setNotice({
        kind: 'ok',
        text: `${e.type === 'check_in' ? 'Checked in' : 'Checked out'} at ${e.siteName ?? e.projectName}, ${time(e.capturedAt)}`,
      });
      router.refresh();
    } else {
      setNotice({ kind: 'error', text: result.error?.message ?? 'Something went wrong' });
    }
  }

  async function onTap() {
    if (hasUnsent && unsent.current) return send(unsent.current);
    const project = projects.find((p) => p.id === projectId);
    if (!project) return;
    setNotice(null);
    setPhase('locating');
    let position: GeolocationPosition;
    try {
      position = await locate();
    } catch (err) {
      setPhase('idle');
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'No location' });
      return;
    }
    const { latitude: lat, longitude: lng, accuracy } = position.coords;
    const near = nearestSite(project, lng, lat);
    setFixLine(
      near
        ? near.distanceM === 0
          ? `You're inside ${near.name} · ±${Math.round(accuracy)} m`
          : `${formatMetres(near.distanceM)} from ${near.name} · ±${Math.round(accuracy)} m`
        : null,
    );
    await send({
      action,
      body: {
        clientId: crypto.randomUUID(),
        projectId: project.id,
        capturedAt: new Date(position.timestamp).toISOString(),
        location: { lat, lng, accuracy, isMocked: false },
      },
    });
  }

  if (projects.length === 0 && !checkedIn) {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-neutral-300">
        <MapPin className="mt-0.5 size-4 shrink-0 text-neutral-500" />
        You are not on a GPS site yet. Ask your manager to add you to a project.
      </div>
    );
  }

  const busy = phase !== 'idle';
  const Icon = checkedIn ? LogOut : LogIn;
  const label = hasUnsent
    ? 'Try again'
    : phase === 'locating'
      ? 'Finding you…'
      : phase === 'sending'
        ? 'Sending…'
        : checkedIn
          ? 'Check out'
          : 'Check in';

  return (
    <div className="flex flex-col gap-3">
      {!checkedIn && projects.length > 1 && (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Project">
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={p.id === projectId}
              disabled={busy}
              onClick={() => setProjectId(p.id)}
              className={cn(
                'rounded-full border px-3 py-1.5 text-sm transition',
                p.id === projectId
                  ? 'border-lime-300/60 bg-lime-300/15 text-lime-200'
                  : 'border-white/10 bg-white/5 text-neutral-300 hover:bg-white/10',
              )}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={onTap}
        disabled={busy || !projectId}
        className={cn(
          'inline-flex h-16 items-center justify-between rounded-2xl px-5 text-left text-lg font-semibold transition active:scale-[0.99] disabled:opacity-80',
          checkedIn
            ? 'bg-neutral-100 text-neutral-950 hover:bg-white'
            : 'bg-lime-300 text-neutral-950 shadow-[0_8px_30px_-6px_theme(colors.lime.400/45%)] hover:bg-lime-200',
        )}
      >
        <span className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-full bg-neutral-950/15">
            {busy ? (
              <Loader2 className="size-5 animate-spin" />
            ) : hasUnsent ? (
              <RotateCcw className="size-5" />
            ) : (
              <Icon className="size-5" />
            )}
          </span>
          {label}
        </span>
      </button>

      {fixLine && (
        <p className="flex items-center gap-1.5 text-sm text-neutral-400">
          <MapPin className="size-3.5" /> {fixLine}
        </p>
      )}
      {notice && (
        <p
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={cn(
            'rounded-xl px-3 py-2 text-sm',
            notice.kind === 'ok' ? 'bg-lime-300/10 text-lime-200' : 'bg-red-500/10 text-red-300',
          )}
        >
          {notice.text}
        </p>
      )}

      {attendance.events.length > 0 && (
        <ol className="mt-1 flex flex-col gap-1.5 text-sm">
          {attendance.events.map((e) => (
            <li key={e.id} className="flex items-center justify-between text-neutral-400">
              <span className="flex items-center gap-2">
                <span
                  className={cn(
                    'size-1.5 rounded-full',
                    e.type === 'check_in' ? 'bg-lime-300' : 'bg-neutral-500',
                  )}
                />
                {e.type === 'check_in' ? 'In' : 'Out'} · {e.siteName ?? e.projectName}
              </span>
              <span className="font-mono tabular-nums text-neutral-300">{time(e.capturedAt)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
