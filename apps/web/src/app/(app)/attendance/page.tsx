import type { AttendanceLiveResponse } from '@workforce/validators';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LiveBoard } from '@/components/attendance/live-board';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Attendance' };

/** Live board for admins and managers (plan §6.3). Workers have their own screen at /worker. */
export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string }>;
}) {
  const [me, current, { projectId }] = await Promise.all([
    getMe(),
    getCurrentMembership(),
    searchParams,
  ]);
  if (!me || !current) redirect('/login');
  if (current.role === 'worker') redirect('/worker');

  const api = await getServerApi();
  const header = { 'x-company-id': current.companyId };
  const [live, projectList] = await Promise.all([
    api.GET('/api/v1/attendance/live', {
      params: { header, query: projectId ? { projectId } : {} },
      cache: 'no-store',
    }),
    api.GET('/api/v1/projects', { params: { header }, cache: 'no-store' }),
  ]);
  if (!live.data) throw new Error(live.error?.message ?? 'Could not load attendance');

  const gpsProjects = (projectList.data?.items ?? [])
    .filter((p) => p.type === 'gps' && p.status === 'active')
    .map((p) => ({ id: p.id, name: p.name }));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Attendance</h1>
        <p className="text-sm text-muted-foreground">
          Who is on site today at {current.companyName}. Updates every 30 seconds.
        </p>
      </div>
      <LiveBoard
        board={live.data as AttendanceLiveResponse}
        companyId={current.companyId}
        projects={gpsProjects}
        projectId={projectId ?? null}
      />
    </div>
  );
}
