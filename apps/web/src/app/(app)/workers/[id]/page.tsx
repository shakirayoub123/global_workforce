import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { WorkerDocumentsPanel } from '@/components/workers/worker-documents-panel';
import { WorkerProfileForm } from '@/components/workers/worker-profile-form';
import { WorkerSignInLinkPanel } from '@/components/workers/worker-sign-in-link-panel';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Worker' };

type Params = Promise<{ id: string }>;

export default async function WorkerDetailPage({ params }: { params: Params }) {
  const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
  if (!me || !current) redirect('/login');
  if (current.role === 'worker') notFound();

  const { id } = await params;
  const api = await getServerApi();
  const request = {
    params: { header: { 'x-company-id': current.companyId }, path: { id } },
    cache: 'no-store',
  } as const;
  const canEditAdminOnly = current.role === 'admin';
  const [{ data: worker, response }, { data: documents }, { data: shiftList }, linkRes] =
    await Promise.all([
      api.GET('/api/v1/workers/{id}', request),
      api.GET('/api/v1/workers/{id}/documents', request),
      api.GET('/api/v1/shifts', {
        params: { header: { 'x-company-id': current.companyId } },
        cache: 'no-store',
      }),
      // Only admins can read the link metadata; managers skip.
      canEditAdminOnly
        ? api.GET('/api/v1/members/workers/{id}/sign-in-link', request)
        : Promise.resolve({ data: null }),
    ]);
  if (response.status === 404 || !worker) notFound();

  const canEdit = current.role === 'admin';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/workers"
          className="-ml-2 inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Back to workers
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{worker.name}</h1>
          {worker.status === 'disabled' && <Badge>Disabled</Badge>}
          {worker.pinLocked && (
            <Badge className="bg-destructive/10 text-destructive">PIN locked</Badge>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          Employee code{' '}
          <span className="font-mono font-medium text-foreground">
            {worker.employeeCode ?? '—'}
          </span>{' '}
          · signs in on {current.companyName}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>Personal details, pay rate and shift.</CardDescription>
        </CardHeader>
        <CardContent>
          <WorkerProfileForm
            worker={worker as unknown as import('@workforce/validators').Worker}
            companyId={current.companyId}
            canEdit={canEdit}
            shifts={shiftList?.items ?? []}
          />
        </CardContent>
      </Card>

      <WorkerDocumentsPanel
        workerId={worker.id}
        companyId={current.companyId}
        canEdit={canEdit}
        initialDocuments={documents?.items ?? []}
      />

      {canEditAdminOnly && (
        <WorkerSignInLinkPanel
          workerId={worker.id}
          workerName={worker.name}
          workerPhone={worker.profile.phone ?? null}
          companyId={current.companyId}
          initialLink={linkRes.data ?? null}
        />
      )}
    </div>
  );
}
