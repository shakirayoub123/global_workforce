'use client';

import type { Member, MembershipRole, UpdateMemberRequest } from '@workforce/validators';
import { KeyRound, MoreHorizontal, Search, UserCheck, UserPlus, UserX } from 'lucide-react';
import { useState } from 'react';
import { initials } from '@/components/app/nav-user';
import { FormError } from '@/components/auth/form-error';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api } from '@/lib/api';
import { AddWorkerDialog, SetPinDialog } from './worker-dialogs';

const ROLES: { value: MembershipRole; label: string }[] = [
  { value: 'admin', label: 'Admin' },
  { value: 'manager', label: 'Manager' },
  { value: 'worker', label: 'Worker' },
];
// Workers sign in with a PIN, others with email, so the menu never switches between them.
const EMAIL_ROLES = ROLES.filter((r) => r.value !== 'worker');
const ROLE_LABEL = Object.fromEntries(ROLES.map((r) => [r.value, r.label])) as Record<
  MembershipRole,
  string
>;

const STATUS_BADGE = {
  active: {
    label: 'Active',
    className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  },
  invited: { label: 'Invited', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  disabled: { label: 'Disabled', className: 'bg-muted text-muted-foreground' },
} as const;

const joined = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

/** Searchable member list. Admins get an actions menu; the API enforces every rule. */
export function MembersTable({
  initialMembers,
  companyId,
  companyCode,
  currentUserId,
  canManage,
}: {
  initialMembers: Member[];
  companyId: string;
  /** The company's slug, which workers type at sign-in. */
  companyCode: string;
  currentUserId: string;
  canManage: boolean;
}) {
  const [members, setMembers] = useState(initialMembers);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [pinFor, setPinFor] = useState<Member | null>(null);
  const replace = (member: Member) =>
    setMembers((all) => all.map((m) => (m.id === member.id ? member : m)));

  const q = query.trim().toLowerCase();
  const shown = q
    ? members.filter((m) =>
        [m.name, subtitle(m), m.employeeCode ?? ''].some((v) => v.toLowerCase().includes(q)),
      )
    : members;

  async function update(member: Member, change: UpdateMemberRequest) {
    setBusyId(member.id);
    setError(null);
    try {
      const { data, error } = await api.PATCH('/api/v1/members/{id}', {
        params: { path: { id: member.id }, header: { 'x-company-id': companyId } },
        body: change,
      });
      if (data) replace(data);
      else setError(error?.message ?? 'Something went wrong. Please try again.');
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search name, email or code"
              aria-label="Search members"
              className="pl-8"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-3">
            <p className="text-sm text-muted-foreground">
              {shown.length === members.length
                ? `${members.length} ${members.length === 1 ? 'member' : 'members'}`
                : `${shown.length} of ${members.length}`}
            </p>
            {canManage && (
              <Button variant="outline" onClick={() => setAdding(true)}>
                <UserPlus /> Add worker
              </Button>
            )}
          </div>
        </div>

        {error && <FormError message={error} />}

        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden md:table-cell">Employee code</TableHead>
                <TableHead className="hidden md:table-cell">Joined</TableHead>
                {canManage && <TableHead className="w-12" aria-label="Actions" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={canManage ? 6 : 5}
                    className="h-24 text-center text-muted-foreground"
                  >
                    No one matches “{query.trim()}”.
                  </TableCell>
                </TableRow>
              )}
              {shown.map((m) => {
                const isYou = m.userId === currentUserId;
                const status = STATUS_BADGE[m.status];
                return (
                  <TableRow key={m.id} className={m.status === 'disabled' ? 'opacity-60' : ''}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-3">
                        <Avatar className="size-8">
                          <AvatarFallback className="text-xs">{initials(m.name)}</AvatarFallback>
                        </Avatar>
                        <div className="grid leading-tight">
                          <span className="font-medium">
                            {m.name}
                            {isYou && (
                              <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                                (you)
                              </span>
                            )}
                          </span>
                          <span className="text-xs text-muted-foreground">{subtitle(m)}</span>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={m.role === 'admin' ? 'default' : 'secondary'}>
                        {ROLE_LABEL[m.role]}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <Badge className={status.className}>{status.label}</Badge>
                        {m.pinLocked && (
                          <Badge className="bg-destructive/10 text-destructive">PIN locked</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="hidden font-mono text-xs md:table-cell">
                      {m.employeeCode ?? <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {joined.format(new Date(m.joinedAt))}
                    </TableCell>
                    {canManage && (
                      <TableCell className="pr-4 text-right">
                        {!isYou && (
                          <MemberActions
                            member={m}
                            busy={busyId === m.id}
                            onChange={(change) => update(m, change)}
                            onSetPin={() => setPinFor(m)}
                          />
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </CardContent>
      {canManage && (
        <>
          <AddWorkerDialog
            open={adding}
            onOpenChange={setAdding}
            companyId={companyId}
            companyCode={companyCode}
            onAdded={(member) => setMembers((all) => [...all, member])}
          />
          <SetPinDialog
            member={pinFor}
            onClose={() => setPinFor(null)}
            companyId={companyId}
            companyCode={companyCode}
            onUpdated={replace}
          />
        </>
      )}
    </Card>
  );
}

/** Workers have no email; show how they sign in instead. */
function subtitle(m: Member): string {
  return m.role === 'worker' ? 'Signs in with a PIN' : m.email;
}

function MemberActions({
  member,
  busy,
  onChange,
  onSetPin,
}: {
  member: Member;
  busy: boolean;
  onChange: (change: UpdateMemberRequest) => void;
  onSetPin: () => void;
}) {
  const isWorker = member.role === 'worker';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={busy}
            aria-label={`Actions for ${member.name}`}
          />
        }
      >
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {isWorker ? (
          <DropdownMenuItem onClick={onSetPin}>
            <KeyRound /> {member.pinLocked ? 'Unlock with a new PIN' : 'Set new PIN'}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuGroup>
            <DropdownMenuLabel>Role</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={member.role}
              onValueChange={(role: MembershipRole) => {
                if (role !== member.role) onChange({ role });
              }}
            >
              {EMAIL_ROLES.map((r) => (
                <DropdownMenuRadioItem key={r.value} value={r.value}>
                  {r.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
        )}
        {member.status !== 'invited' && (
          <>
            <DropdownMenuSeparator />
            {member.status === 'active' ? (
              <DropdownMenuItem
                variant="destructive"
                onClick={() => onChange({ status: 'disabled' })}
              >
                <UserX /> Disable access
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => onChange({ status: 'active' })}>
                <UserCheck /> Restore access
              </DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
