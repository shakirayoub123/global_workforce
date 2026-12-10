'use client';

import type { Member, Worker } from '@workforce/validators';
import { KeyRound, Link2, MoreHorizontal, Search, Upload, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { initials } from '@/components/app/nav-user';
import { SetPinDialog } from '@/components/team/worker-dialogs';
import { SendSignInLinkDialog } from '@/components/workers/send-sign-in-link-dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import { formatRupees, payTypeLabel } from '@/lib/money';

const STATUS_BADGE: Record<Worker['status'], { label: string; className: string }> = {
  active: {
    label: 'Active',
    className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  },
  invited: { label: 'Invited', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  disabled: { label: 'Disabled', className: 'bg-muted text-muted-foreground' },
};

/**
 * Searchable worker list with pay type, rate and status. Admins can add workers
 * and reset a worker's PIN; everyone sees the detail page.
 */
export function WorkersTable({
  initialWorkers,
  companyId,
  companyCode,
  canManage,
}: {
  initialWorkers: Worker[];
  companyId: string;
  companyCode: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [workers, setWorkers] = useState(initialWorkers);
  const [query, setQuery] = useState('');
  const [pinFor, setPinFor] = useState<Worker | null>(null);
  const [sendLinkFor, setSendLinkFor] = useState<Worker | null>(null);

  const q = query.trim().toLowerCase();
  const shown = q
    ? workers.filter((w) =>
        [w.name, w.employeeCode ?? '', w.profile.phone ?? ''].some((v) =>
          v.toLowerCase().includes(q),
        ),
      )
    : workers;

  function onPinUpdated(member: Member) {
    setWorkers((all) =>
      all.map((w) => (w.id === member.id ? { ...w, pinLocked: member.pinLocked } : w)),
    );
  }

  /** Adapt a Worker for the shared PIN dialog, which asks for a Member. */
  const asMember = (w: Worker): Member => ({
    id: w.id,
    userId: w.userId,
    name: w.name,
    email: '',
    role: 'worker',
    status: w.status,
    employeeCode: w.employeeCode,
    pinLocked: w.pinLocked,
    joinedAt: w.joinedAt,
  });

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search name, code or phone"
              aria-label="Search workers"
              className="pl-8"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-3">
            <p className="text-sm text-muted-foreground">
              {shown.length === workers.length
                ? `${workers.length} ${workers.length === 1 ? 'worker' : 'workers'}`
                : `${shown.length} of ${workers.length}`}
            </p>
            {canManage && (
              <>
                <Button variant="outline" onClick={() => router.push('/workers/import')}>
                  <Upload /> Import
                </Button>
                <Button onClick={() => router.push('/workers/new')}>
                  <UserPlus /> Add worker
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Name</TableHead>
                <TableHead>Employee code</TableHead>
                <TableHead className="hidden md:table-cell">Phone</TableHead>
                <TableHead>Pay</TableHead>
                <TableHead>Status</TableHead>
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
                    {workers.length === 0
                      ? 'No workers yet. Add one, or import from Excel.'
                      : `No one matches “${query.trim()}”.`}
                  </TableCell>
                </TableRow>
              )}
              {shown.map((w) => {
                const status = STATUS_BADGE[w.status];
                return (
                  <TableRow key={w.id} className={w.status === 'disabled' ? 'opacity-60' : ''}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-3">
                        <Avatar className="size-8">
                          <AvatarFallback className="text-xs">{initials(w.name)}</AvatarFallback>
                        </Avatar>
                        <Link href={`/workers/${w.id}`} className="font-medium hover:underline">
                          {w.name}
                        </Link>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {w.employeeCode ?? <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {w.profile.phone ?? '—'}
                    </TableCell>
                    <TableCell>
                      <div className="grid leading-tight">
                        <span className="tabular-nums">{formatRupees(w.profile.rateMinor)}</span>
                        <span className="text-xs text-muted-foreground">
                          {payTypeLabel(w.profile.payType)}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <Badge className={status.className}>{status.label}</Badge>
                        {w.pinLocked && (
                          <Badge className="bg-destructive/10 text-destructive">PIN locked</Badge>
                        )}
                      </div>
                    </TableCell>
                    {canManage && (
                      <TableCell className="pr-4 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Actions for ${w.name}`}
                              />
                            }
                          >
                            <MoreHorizontal />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="min-w-44">
                            <DropdownMenuItem
                              render={<Link href={`/workers/${w.id}`}>Edit profile</Link>}
                            />
                            <DropdownMenuItem onClick={() => setSendLinkFor(w)}>
                              <Link2 />
                              Send sign-in link
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setPinFor(w)}>
                              <KeyRound />
                              {w.pinLocked ? 'Unlock with a new PIN' : 'Set new PIN'}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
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
          <SetPinDialog
            member={pinFor ? asMember(pinFor) : null}
            onClose={() => setPinFor(null)}
            companyId={companyId}
            companyCode={companyCode}
            onUpdated={onPinUpdated}
          />
          <SendSignInLinkDialog
            target={
              sendLinkFor
                ? {
                    workerId: sendLinkFor.id,
                    workerName: sendLinkFor.name,
                    workerPhone: sendLinkFor.profile.phone ?? null,
                  }
                : null
            }
            companyId={companyId}
            onClose={() => setSendLinkFor(null)}
          />
        </>
      )}
    </Card>
  );
}
