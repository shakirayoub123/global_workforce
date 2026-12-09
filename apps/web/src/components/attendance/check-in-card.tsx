'use client';

import type {
  AttendanceEventType,
  AttendanceProject,
  AttendanceRequest,
  MyAttendanceResponse,
} from '@workforce/validators';
import { Camera, Clock, Loader2, LogIn, LogOut, MapPin, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import {
  flushQueue,
  isNetworkError,
  listQueued,
  saveQueued,
  uploadSelfie,
  type QueuedEvent,
} from '@/lib/attendance-queue';
import { distanceToSiteM, formatMetres } from '@/lib/geo';
import { shrinkPhoto } from '@/lib/image';
import { cn } from '@/lib/utils';

type Phase = 'idle' | 'camera' | 'preparing' | 'locating' | 'sending';
type Notice = { kind: 'ok' | 'error' | 'queued'; text: string };

/** How often to retry sending the queue while something is waiting. */
const RETRY_MS = 30_000;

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
 * The big Check in / Check out button (plan §7, worker screen). The phone's position is
 * only a hint shown to the worker: the API decides inside or outside the fence. With no
 * signal the event (and its selfie) is saved on the phone and sent later (plan §6.3).
 */
export function CheckInCard({
  attendance,
  companyId,
  userId,
}: {
  attendance: MyAttendanceResponse;
  companyId: string;
  userId: string;
}) {
  const router = useRouter();
  const projects = attendance.projects;
  const [projectId, setProjectId] = useState<string | null>(
    attendance.openProjectId ?? projects[0]?.id ?? null,
  );
  const [phase, setPhase] = useState<Phase>('idle');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [fixLine, setFixLine] = useState<string | null>(null);
  const [queued, setQueued] = useState<QueuedEvent[]>([]);
  const camera = useRef<HTMLInputElement>(null);
  const gpsFix = useRef<Promise<GeolocationPosition> | null>(null);

  // What the worker sees includes events still waiting on the phone.
  const lastQueued = queued.at(-1);
  const checkedIn = lastQueued ? lastQueued.type === 'check_in' : attendance.state === 'checked_in';
  const openProjectId = lastQueued
    ? lastQueued.type === 'check_in'
      ? lastQueued.body.projectId
      : null
    : attendance.openProjectId;
  const targetProjectId = checkedIn ? openProjectId : projectId;
  const type: AttendanceEventType = checkedIn ? 'check_out' : 'check_in';

  const time = (iso: string) =>
    new Intl.DateTimeFormat('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: attendance.timezone,
    }).format(new Date(iso));

  /** Sends whatever is queued; reports what the server refused. */
  const syncNow = useCallback(async () => {
    if (typeof indexedDB === 'undefined') return;
    try {
      const result = await flushQueue(userId, companyId);
      setQueued(await listQueued(userId, companyId));
      if (result.rejected.length > 0) {
        setNotice({
          kind: 'error',
          text: result.rejected
            .map(
              (r) =>
                `Not saved: ${r.item.type === 'check_in' ? 'in' : 'out'} at ${time(r.item.body.capturedAt)} — ${r.message}`,
            )
            .join('\n'),
        });
      } else if (result.sent > 0) {
        setNotice({ kind: 'ok', text: 'Saved attendance sent.' });
      }
      if (result.sent > 0 || result.rejected.length > 0) router.refresh();
    } catch {
      // IndexedDB unavailable (private mode): nothing to send.
    }
    // `time` only formats; the time zone doesn't change while the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, companyId, router]);

  // Send the queue on open, when the network comes back, and every 30 s.
  useEffect(() => {
    const first = window.setTimeout(() => void syncNow(), 0);
    const onOnline = () => void syncNow();
    window.addEventListener('online', onOnline);
    const timer = window.setInterval(() => void syncNow(), RETRY_MS);
    return () => {
      window.clearTimeout(first);
      window.removeEventListener('online', onOnline);
      window.clearInterval(timer);
    };
  }, [syncNow]);

  async function queue(body: AttendanceRequest, photo: Blob | null) {
    await saveQueued({
      clientId: body.clientId,
      userId,
      companyId,
      type,
      body,
      photo,
      queuedAt: Date.now(),
    });
    setQueued(await listQueued(userId, companyId));
    setNotice({
      kind: 'queued',
      text: `No signal. ${type === 'check_in' ? 'Check-in' : 'Check-out'} saved on this phone at ${time(body.capturedAt)}; it will be sent when you are back online.`,
    });
  }

  /** Try to send now; with no network, keep it on the phone instead. */
  async function deliver(body: AttendanceRequest, photo: Blob | null) {
    setPhase('sending');
    try {
      if (queued.length > 0) {
        // Older events go first, so the day's order stays right.
        await queue(body, photo);
        await syncNow();
        return;
      }
      let sendBody = body;
      if (photo) sendBody = { ...body, selfieKey: await uploadSelfie(companyId, photo) };
      const init = { params: { header: { 'x-company-id': companyId } }, body: sendBody };
      const result =
        type === 'check_in'
          ? await api.POST('/api/v1/attendance/check-in', init)
          : await api.POST('/api/v1/attendance/check-out', init);
      if (result.data) {
        const e = result.data;
        setNotice({
          kind: 'ok',
          text: `${e.type === 'check_in' ? 'Checked in' : 'Checked out'} at ${e.siteName ?? e.projectName}, ${time(e.capturedAt)}`,
        });
        router.refresh();
      } else if (result.response.status >= 500) {
        await queue(sendBody, null); // server trouble: keep it and retry
      } else {
        setNotice({ kind: 'error', text: result.error?.message ?? 'Something went wrong' });
      }
    } catch (err) {
      if (isNetworkError(err)) await queue(body, photo);
      else
        setNotice({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Something went wrong',
        });
    } finally {
      setPhase('idle');
    }
  }

  /** Starts the GPS fix now, so it runs while the worker takes the selfie. */
  function startLocating() {
    const promise = locate();
    promise.catch(() => {}); // handled when awaited in finish()
    gpsFix.current = promise;
  }

  /** Main button: open the front camera and start GPS at the same time. */
  function onTap() {
    setNotice(null);
    startLocating();
    setPhase('camera');
    camera.current?.click();
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setPhase('preparing');
    let photo: Blob;
    try {
      photo = await shrinkPhoto(file);
    } catch (err) {
      setPhase('idle');
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not read the photo',
      });
      return;
    }
    await finish(photo);
  }

  function withoutPhoto() {
    setNotice(null);
    startLocating();
    void finish(null);
  }

  async function finish(photo: Blob | null) {
    const project = projects.find((p) => p.id === targetProjectId);
    if (!targetProjectId || !gpsFix.current) return;
    setPhase('locating');
    let position: GeolocationPosition;
    try {
      position = await gpsFix.current;
    } catch (err) {
      setPhase('idle');
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'No location' });
      return;
    }
    const { latitude: lat, longitude: lng, accuracy } = position.coords;
    const near = project ? nearestSite(project, lng, lat) : null;
    setFixLine(
      near
        ? near.distanceM === 0
          ? `You're inside ${near.name} · ±${Math.round(accuracy)} m`
          : `${formatMetres(near.distanceM)} from ${near.name} · ±${Math.round(accuracy)} m`
        : null,
    );
    await deliver(
      {
        clientId: crypto.randomUUID(),
        projectId: targetProjectId,
        capturedAt: new Date(position.timestamp).toISOString(),
        location: { lat, lng, accuracy, isMocked: false },
      },
      photo,
    );
  }

  if (projects.length === 0 && !checkedIn) {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-neutral-300">
        <MapPin className="mt-0.5 size-4 shrink-0 text-neutral-500" />
        You are not on a GPS site yet. Ask your manager to add you to a project.
      </div>
    );
  }

  const busy = phase === 'preparing' || phase === 'locating' || phase === 'sending';
  const Icon = checkedIn ? LogOut : LogIn;
  const label =
    phase === 'preparing'
      ? 'Preparing photo…'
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
        disabled={busy || !targetProjectId}
        className={cn(
          'inline-flex h-16 items-center justify-between rounded-2xl px-5 text-left text-lg font-semibold transition active:scale-[0.99] disabled:opacity-80',
          checkedIn
            ? 'bg-neutral-100 text-neutral-950 hover:bg-white'
            : 'bg-lime-300 text-neutral-950 shadow-[0_8px_30px_-6px_theme(colors.lime.400/45%)] hover:bg-lime-200',
        )}
      >
        <span className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-full bg-neutral-950/15">
            {busy ? <Loader2 className="size-5 animate-spin" /> : <Icon className="size-5" />}
          </span>
          {label}
        </span>
        {!busy && <Camera className="size-5 opacity-60" aria-label="with a selfie" />}
      </button>
      {/* Front camera on phones; a file picker on computers. */}
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="user"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // so the same photo can be picked again after an error
          void onPhoto(file);
        }}
      />
      {!busy && (
        <button
          type="button"
          onClick={withoutPhoto}
          disabled={!targetProjectId}
          className="self-start text-sm text-neutral-500 underline-offset-4 hover:text-neutral-300 hover:underline"
        >
          No camera? {checkedIn ? 'Check out' : 'Check in'} without a photo
        </button>
      )}

      {fixLine && (
        <p className="flex items-center gap-1.5 text-sm text-neutral-400">
          <MapPin className="size-3.5" /> {fixLine}
        </p>
      )}
      {notice && (
        <p
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={cn(
            'rounded-xl px-3 py-2 text-sm whitespace-pre-line',
            notice.kind === 'ok' && 'bg-lime-300/10 text-lime-200',
            notice.kind === 'queued' && 'bg-amber-400/10 text-amber-200',
            notice.kind === 'error' && 'bg-red-500/10 text-red-300',
          )}
        >
          {notice.text}
        </p>
      )}

      {(attendance.events.length > 0 || queued.length > 0) && (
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
                {e.hasSelfie && (
                  <Camera className="size-3.5 text-neutral-500" aria-label="selfie" />
                )}
              </span>
              <span className="font-mono text-neutral-300 tabular-nums">{time(e.capturedAt)}</span>
            </li>
          ))}
          {queued.map((q) => (
            <li key={q.clientId} className="flex items-center justify-between text-amber-200/80">
              <span className="flex items-center gap-2">
                <Clock className="size-3.5" />
                {q.type === 'check_in' ? 'In' : 'Out'} · waiting to send
                {(q.photo || q.body.selfieKey) && (
                  <Camera className="size-3.5 opacity-70" aria-label="selfie" />
                )}
              </span>
              <span className="font-mono tabular-nums">{time(q.body.capturedAt)}</span>
            </li>
          ))}
        </ol>
      )}
      {queued.length > 0 && phase === 'idle' && (
        <button
          type="button"
          onClick={() => void syncNow()}
          className="inline-flex items-center gap-1.5 self-start text-sm text-amber-200/90 hover:text-amber-100"
        >
          <RefreshCw className="size-3.5" /> Send now
        </button>
      )}
    </div>
  );
}
