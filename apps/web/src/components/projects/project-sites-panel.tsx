'use client';

import type { Position, ProjectSite } from '@workforce/validators';
import { MapPin, Pencil, Plus, Trash2, X } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { formatMetres } from '@/lib/geo';

// Dynamic to keep MapLibre off the server bundle; it talks to the DOM on mount.
const SiteMap = dynamic(() => import('./site-map').then((m) => m.SiteMap), {
  ssr: false,
  loading: () => (
    <div className="h-72 w-full animate-pulse rounded-xl border bg-muted" aria-hidden />
  ),
});

type DialogState = { kind: 'closed' } | { kind: 'create' } | { kind: 'edit'; site: ProjectSite };

export function ProjectSitesPanel({
  projectId,
  companyId,
  canEdit,
  initialSites,
}: {
  projectId: string;
  companyId: string;
  canEdit: boolean;
  initialSites: ProjectSite[];
}) {
  const [sites, setSites] = useState(initialSites);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'closed' });
  const [error, setError] = useState<string | null>(null);

  async function remove(site: ProjectSite) {
    if (!confirm(`Remove the site "${site.name}"?`)) return;
    setError(null);
    try {
      const { response, error } = await api.DELETE('/api/v1/projects/{id}/sites/{siteId}', {
        params: {
          header: { 'x-company-id': companyId },
          path: { id: projectId, siteId: site.id },
        },
      });
      if (response.status === 204) {
        setSites((all) => all.filter((s) => s.id !== site.id));
      } else {
        setError(error?.message ?? 'Could not remove the site.');
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <CardTitle className="flex items-center gap-2">
            <MapPin className="size-5 text-muted-foreground" />
            Sites
          </CardTitle>
          <CardDescription>
            Where workers check in. Draw a circle for a single site; polygons come later.
          </CardDescription>
        </div>
        {canEdit && (
          <Button onClick={() => setDialog({ kind: 'create' })}>
            <Plus /> Add site
          </Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error && (
          <div className="flex items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss"
              className="opacity-70 hover:opacity-100"
            >
              <X className="size-4" />
            </button>
          </div>
        )}
        {sites.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed py-8 text-center">
            <div className="grid size-12 place-items-center rounded-2xl bg-muted text-muted-foreground">
              <MapPin className="size-5" />
            </div>
            <p className="max-w-sm text-sm text-muted-foreground">
              Add one or more sites so the GPS check-in in S3 knows when a worker is inside the
              fence.
            </p>
            {canEdit && (
              <Button variant="outline" onClick={() => setDialog({ kind: 'create' })}>
                <Plus /> Add the first site
              </Button>
            )}
          </div>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {sites.map((s) => (
              <li key={s.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col leading-tight">
                    <p className="truncate text-sm font-semibold">{s.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {s.address ?? 'No address'}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {s.shape === 'circle' && s.circle
                        ? `${formatMetres(s.circle.radiusM)} radius · ${fmtCenter(s.circle.center)}`
                        : 'Polygon'}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setDialog({ kind: 'edit', site: s })}
                        aria-label={`Edit ${s.name}`}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => remove(s)}
                        aria-label={`Remove ${s.name}`}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  )}
                </div>
                <SiteMap
                  className="h-40 w-full overflow-hidden rounded-lg border bg-muted"
                  center={s.shape === 'circle' ? (s.circle?.center ?? null) : null}
                  radiusM={s.shape === 'circle' ? (s.circle?.radiusM ?? 100) : 100}
                  editable={false}
                />
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <SiteDialog
        state={dialog}
        onClose={() => setDialog({ kind: 'closed' })}
        onSaved={(site) => {
          setSites((all) => {
            const without = all.filter((s) => s.id !== site.id);
            return [...without, site].sort((a, b) => a.name.localeCompare(b.name));
          });
          setDialog({ kind: 'closed' });
        }}
        projectId={projectId}
        companyId={companyId}
      />
    </Card>
  );
}

function fmtCenter([lng, lat]: Position): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

/* ---------- Add / edit site dialog ---------- */

const DEFAULT_RADIUS = 100;

function SiteDialog({
  state,
  onClose,
  onSaved,
  projectId,
  companyId,
}: {
  state: DialogState;
  onClose: () => void;
  onSaved: (site: ProjectSite) => void;
  projectId: string;
  companyId: string;
}) {
  const open = state.kind !== 'closed';
  const editing = state.kind === 'edit' ? state.site : null;
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        {open && (
          // Remount on every open so the form starts fresh without useEffect-driven setState.
          <SiteDialogForm
            key={editing?.id ?? 'new'}
            editing={editing}
            onClose={onClose}
            onSaved={onSaved}
            projectId={projectId}
            companyId={companyId}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function SiteDialogForm({
  editing,
  onClose,
  onSaved,
  projectId,
  companyId,
}: {
  editing: ProjectSite | null;
  onClose: () => void;
  onSaved: (site: ProjectSite) => void;
  projectId: string;
  companyId: string;
}) {
  const initial =
    editing && editing.shape === 'circle' && editing.circle
      ? {
          name: editing.name,
          address: editing.address ?? '',
          center: editing.circle.center as Position | null,
          radiusM: editing.circle.radiusM,
        }
      : { name: '', address: '', center: null as Position | null, radiusM: DEFAULT_RADIUS };

  const [name, setName] = useState(initial.name);
  const [address, setAddress] = useState(initial.address);
  const [center, setCenter] = useState<Position | null>(initial.center);
  const [radiusM, setRadiusM] = useState<number>(initial.radiusM);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function useMyLocation() {
    if (!('geolocation' in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => setCenter([pos.coords.longitude, pos.coords.latitude]),
      () => setError('Could not read your location. Click the map to place the centre.'),
      { enableHighAccuracy: true, timeout: 5_000 },
    );
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Enter a site name.');
      return;
    }
    if (!center) {
      setError('Click the map to place the site centre first.');
      return;
    }
    setPending(true);
    try {
      const body = {
        name: name.trim(),
        ...(address.trim() ? { address: address.trim() } : {}),
        circle: { center, radiusM },
      };
      if (editing) {
        const { data, error } = await api.PATCH('/api/v1/projects/{id}/sites/{siteId}', {
          params: {
            header: { 'x-company-id': companyId },
            path: { id: projectId, siteId: editing.id },
          },
          body,
        });
        // openapi-typescript loosens Zod tuples; the API already Zod-validated.
        if (data) onSaved(data as ProjectSite);
        else setError(error?.message ?? 'Could not save the site.');
      } else {
        const { data, error } = await api.POST('/api/v1/projects/{id}/sites', {
          params: { header: { 'x-company-id': companyId }, path: { id: projectId } },
          body,
        });
        if (data) onSaved(data as ProjectSite);
        else setError(error?.message ?? 'Could not add the site.');
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{editing ? `Edit ${editing.name}` : 'Add a site'}</DialogTitle>
        <DialogDescription>
          Click the map to place the centre, then drag the radius to match the work area.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 md:grid-cols-[1fr_auto]">
        <div className="flex flex-col gap-2">
          <Label htmlFor="site-name">
            Name <span className="ml-0.5 text-destructive">*</span>
          </Label>
          <Input
            id="site-name"
            required
            minLength={2}
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Tower B main gate"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="site-radius">Radius · {formatMetres(radiusM)}</Label>
          <input
            id="site-radius"
            type="range"
            min={10}
            max={2000}
            step={5}
            value={radiusM}
            onChange={(e) => setRadiusM(Number(e.target.value))}
            className="h-11 w-56 accent-primary"
          />
        </div>
        <div className="flex flex-col gap-2 md:col-span-2">
          <Label htmlFor="site-address">Address</Label>
          <Input
            id="site-address"
            maxLength={500}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Street, city — shown on reports and worker handover slips"
          />
        </div>
      </div>

      <SiteMap center={center} radiusM={radiusM} editable onCenterChange={setCenter} />

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {center ? (
            <>
              Centre: <span className="font-mono text-foreground">{fmtCenter(center)}</span>
            </>
          ) : (
            'Click the map to drop a pin.'
          )}
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={useMyLocation}>
          Use my location
        </Button>
      </div>

      {error && (
        <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : editing ? 'Save changes' : 'Add site'}
        </Button>
      </DialogFooter>
    </form>
  );
}
