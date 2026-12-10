'use client';

import type { Member, MembershipRole, ProjectMember } from '@workforce/validators';
import { Check, HardHat, Plus, Search, UserMinus, UsersRound, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { initials } from '@/components/app/nav-user';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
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
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const ROLE_LABEL: Record<MembershipRole, string> = {
  admin: 'Admin',
  manager: 'Manager',
  worker: 'Worker',
};

export function ProjectMembersPanel({
  projectId,
  companyId,
  canEdit,
  initialMembers,
  candidates,
}: {
  projectId: string;
  companyId: string;
  canEdit: boolean;
  initialMembers: ProjectMember[];
  candidates: Member[];
}) {
  const [members, setMembers] = useState(initialMembers);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const assignedIds = useMemo(() => new Set(members.map((m) => m.membershipId)), [members]);
  const available = useMemo(
    () =>
      candidates
        .filter((c) => !assignedIds.has(c.id) && c.status === 'active')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [candidates, assignedIds],
  );
  const q = filter.trim().toLowerCase();
  const shownCandidates = q
    ? available.filter((c) =>
        [c.name, c.employeeCode ?? '', c.email].some((v) => v.toLowerCase().includes(q)),
      )
    : available;

  async function add(candidate: Member) {
    setBusy(candidate.id);
    setError(null);
    try {
      const { data, error } = await api.POST('/api/v1/projects/{id}/members', {
        params: { header: { 'x-company-id': companyId }, path: { id: projectId } },
        body: { membershipId: candidate.id },
      });
      if (data) {
        setMembers((all) => [...all, data].sort(byRoleThenName));
        setPicking(false);
      } else {
        setError(error?.message ?? 'Could not assign. Please try again.');
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function remove(member: ProjectMember) {
    if (!confirm(`Remove ${member.name} from this project?`)) return;
    setBusy(member.membershipId);
    setError(null);
    try {
      const { response, error } = await api.DELETE('/api/v1/projects/{id}/members/{membershipId}', {
        params: {
          header: { 'x-company-id': companyId },
          path: { id: projectId, membershipId: member.membershipId },
        },
      });
      if (response.status === 204) {
        setMembers((all) => all.filter((m) => m.id !== member.id));
      } else {
        setError(error?.message ?? 'Could not remove. Please try again.');
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <CardTitle className="flex items-center gap-2">
            <UsersRound className="size-5 text-muted-foreground" />
            People on this project
          </CardTitle>
          <CardDescription>
            {members.length === 0
              ? 'Nobody is on this project yet.'
              : `${members.length} ${members.length === 1 ? 'person' : 'people'} assigned.`}
          </CardDescription>
        </div>
        {canEdit && (
          <Button onClick={() => setPicking(true)}>
            <Plus /> Assign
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
              className="opacity-70 hover:opacity-100"
              aria-label="Dismiss"
            >
              <X className="size-4" />
            </button>
          </div>
        )}
        {members.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed py-8 text-center">
            <div className="grid size-12 place-items-center rounded-2xl bg-muted text-muted-foreground">
              <HardHat className="size-5" />
            </div>
            <p className="max-w-sm text-sm text-muted-foreground">
              Assign workers, managers and admins so they see this project on their home screen.
            </p>
            {canEdit && (
              <Button variant="outline" onClick={() => setPicking(true)}>
                <Plus /> Assign the first person
              </Button>
            )}
          </div>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {members.map((m) => (
              <li key={m.id} className="flex items-center gap-3 rounded-lg border bg-card p-3">
                <Avatar className="size-9">
                  <AvatarFallback className="text-xs">{initials(m.name)}</AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className="truncate text-sm font-semibold">{m.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    <Badge variant="secondary" className="mr-1.5">
                      {ROLE_LABEL[m.role]}
                    </Badge>
                    {m.employeeCode ?? '—'}
                  </span>
                </div>
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => remove(m)}
                    disabled={busy === m.membershipId}
                    aria-label={`Remove ${m.name}`}
                    title="Remove from project"
                  >
                    <UserMinus className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Assign to this project</DialogTitle>
            <DialogDescription>
              Everyone in the company who isn&apos;t already on the project.
            </DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search name, code or email"
              aria-label="Search"
              className="pl-8"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              autoFocus
            />
          </div>
          <div className="-mx-6 max-h-[48vh] overflow-y-auto px-6">
            {shownCandidates.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {available.length === 0
                  ? 'Everyone active is already on this project.'
                  : `No one matches “${filter.trim()}”.`}
              </p>
            ) : (
              <ul className="flex flex-col divide-y">
                {shownCandidates.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 py-2.5">
                    <Avatar className="size-8">
                      <AvatarFallback className="text-xs">{initials(c.name)}</AvatarFallback>
                    </Avatar>
                    <div className="flex min-w-0 flex-1 flex-col leading-tight">
                      <span className="truncate text-sm font-medium">{c.name}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        <Badge variant="secondary" className="mr-1.5">
                          {ROLE_LABEL[c.role]}
                        </Badge>
                        {c.employeeCode ?? c.email}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy === c.id}
                      onClick={() => add(c)}
                    >
                      <Check className={cn('size-4', busy === c.id && 'animate-pulse')} />
                      {busy === c.id ? 'Adding…' : 'Add'}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPicking(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

const ROLE_WEIGHT: Record<MembershipRole, number> = { admin: 0, manager: 1, worker: 2 };
function byRoleThenName(a: ProjectMember, b: ProjectMember): number {
  const r = ROLE_WEIGHT[a.role] - ROLE_WEIGHT[b.role];
  return r !== 0 ? r : a.name.localeCompare(b.name);
}
