import { ShieldAlert } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { ImportWorkers } from '@/components/workers/import-workers';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentMembership, getMe } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Import workers' };

export default async function ImportWorkersPage() {
  const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
  if (!me || !current) redirect('/login');
  if (current.role === 'worker') notFound();
  if (current.role !== 'admin') {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold tracking-tight">Import workers</h1>
        <Card className="max-w-lg">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert className="size-5 text-muted-foreground" /> Admins only
            </CardTitle>
            <CardDescription>
              Managers can see the worker list, but only admins can add or import workers.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <ImportWorkers
      companyId={current.companyId}
      companyName={current.companyName}
      companyCode={current.companySlug}
    />
  );
}
