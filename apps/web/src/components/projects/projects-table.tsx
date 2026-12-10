'use client';

import { PROJECT_STATUS_LABEL, type Project, type ProjectStatus } from '@workforce/validators';
import { FolderKanban, MapPin, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ProgressBar } from '@/components/tasks/task-bits';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const STATUS_BADGE: Record<ProjectStatus, string> = {
  active: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  planned: 'bg-sky-500/10 text-sky-700 dark:text-sky-400',
  on_hold: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  completed: 'bg-muted text-muted-foreground',
  cancelled: 'bg-destructive/10 text-destructive',
};

const dateRange = (start: string | null, end: string | null): string => {
  if (!start && !end) return '—';
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(
      new Date(iso),
    );
  if (start && end) return `${fmt(start)} – ${fmt(end)}`;
  if (start) return `From ${fmt(start)}`;
  return `Until ${fmt(end!)}`;
};

export function ProjectsTable({
  initialProjects,
  canManage,
}: {
  initialProjects: Project[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();
  const shown = q
    ? initialProjects.filter((p) =>
        [p.name, p.code ?? '', p.description ?? ''].some((v) => v.toLowerCase().includes(q)),
      )
    : initialProjects;

  if (initialProjects.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
          <div className="grid size-12 place-items-center rounded-2xl bg-muted text-muted-foreground">
            <FolderKanban className="size-6" />
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-base font-semibold">No projects yet</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Create your first project to track workers, attendance and pay. GPS sites and worker
              assignments follow in S2.3.
            </p>
          </div>
          {canManage && (
            <Button className="mt-2" onClick={() => router.push('/projects/new')}>
              <Plus /> New project
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search name, code or description"
              aria-label="Search projects"
              className="pl-8"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-3">
            <p className="text-sm text-muted-foreground">
              {shown.length === initialProjects.length
                ? `${initialProjects.length} ${initialProjects.length === 1 ? 'project' : 'projects'}`
                : `${shown.length} of ${initialProjects.length}`}
            </p>
            {canManage && (
              <Button onClick={() => router.push('/projects/new')}>
                <Plus /> New project
              </Button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Name</TableHead>
                <TableHead>Code</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden md:table-cell">Dates</TableHead>
                <TableHead className="w-44 pr-4">Progress</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                    No one matches &ldquo;{query.trim()}&rdquo;.
                  </TableCell>
                </TableRow>
              )}
              {shown.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="pl-4">
                    <div className="flex items-start gap-2.5">
                      <span
                        aria-hidden
                        className="mt-2 size-2.5 shrink-0 rounded-full ring-1 ring-border"
                        style={{ backgroundColor: p.color ?? '#cbd5e1' }}
                      />
                      <div>
                        <Link href={`/projects/${p.id}`} className="font-medium hover:underline">
                          {p.name}
                        </Link>
                        {p.description && (
                          <p className="line-clamp-1 max-w-sm text-xs text-muted-foreground">
                            {p.description}
                          </p>
                        )}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {p.code ?? '—'}
                  </TableCell>
                  <TableCell>
                    <Badge variant={p.type === 'gps' ? 'default' : 'secondary'}>
                      {p.type === 'gps' ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="size-3" /> GPS
                        </span>
                      ) : (
                        'Regular'
                      )}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge className={STATUS_BADGE[p.status]}>
                      {PROJECT_STATUS_LABEL[p.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {dateRange(p.startDate, p.endDate)}
                  </TableCell>
                  <TableCell className="pr-4">
                    {p.progress === null ? (
                      <Link
                        href={`/projects/${p.id}/tasks`}
                        className="text-xs text-muted-foreground hover:underline"
                      >
                        No tasks yet
                      </Link>
                    ) : (
                      <Link
                        href={`/projects/${p.id}/tasks`}
                        title={`${p.tasksDone} of ${p.taskCount} tasks done`}
                      >
                        <ProgressBar value={p.progress} />
                      </Link>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
