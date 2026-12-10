import type { MyAttendanceResponse } from '@workforce/validators';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { WorkerHome } from '@/components/app/worker-home';
import {
  WORKER_COOKIE,
  getCurrentMembership,
  getMe,
  getServerApi,
  getServerWorkerApi,
} from '@/lib/api-server';

export const metadata: Metadata = { title: 'Worker' };

type SearchParams = Promise<{ wl?: string | string[] }>;

function today(): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());
}

/**
 * Worker home at `/worker`. Three entry modes, tried in order:
 *  1. `?wl=<token>` — a magic sign-in link. The proxy middleware consumed the
 *     token before this page rendered; the clean `/worker` URL is reached via a
 *     redirect, so this page only sees step 2 or 3.
 *  2. `wf_worker` cookie is set — the magic-link session. Fetches identity and
 *     attendance using it as a Bearer token (ignores admin's cookie).
 *  3. Better Auth session cookie with role = worker — the classic PIN-login
 *     flow. Keeps working for workers who signed in that way.
 */
export default async function WorkerPage({ searchParams }: { searchParams: SearchParams }) {
  // If the proxy's consume step didn't catch `?wl=<token>` (e.g. because fetch
  // failed), fall through to one of the normal paths below.
  const sp = await searchParams;
  if (sp.wl) redirect('/worker');

  const token = (await cookies()).get(WORKER_COOKIE)?.value;

  let companyId: string;
  let companyName: string;
  let userName: string;
  let employeeCode: string | null;
  let apiForData: Awaited<ReturnType<typeof getServerApi>>;

  if (token) {
    // Magic-link session.
    const workerApi = await getServerWorkerApi();
    const { data: me } = await workerApi.GET('/api/v1/me', { cache: 'no-store' });
    const worker = me?.memberships.find((m) => m.role === 'worker' && m.status === 'active');
    if (!me || !worker) redirect('/w/login');
    companyId = worker.companyId;
    companyName = worker.companyName;
    userName = me.user.name;
    employeeCode = worker.employeeCode;
    apiForData = workerApi;
  } else {
    // Classic PIN-login flow (Better Auth cookie).
    const [me, current] = await Promise.all([getMe(), getCurrentMembership()]);
    if (!me || !current) redirect('/w/login');
    if (current.role !== 'worker') redirect('/dashboard');
    companyId = current.companyId;
    companyName = current.companyName;
    userName = me.user.name;
    employeeCode = current.employeeCode ?? null;
    apiForData = await getServerApi();
  }

  const header = { 'x-company-id': companyId };
  const [{ data }, balances, myTasks] = await Promise.all([
    apiForData.GET('/api/v1/attendance/me', { params: { header }, cache: 'no-store' }),
    apiForData.GET('/api/v1/leave-balances', { params: { header, query: {} }, cache: 'no-store' }),
    apiForData.GET('/api/v1/tasks', { params: { header, query: {} }, cache: 'no-store' }),
  ]);
  const openTasks = myTasks.data
    ? myTasks.data.items.filter((t) => t.status !== 'done').length
    : null;
  // Days left this year across leave types that have a limit.
  const limited = (balances.data?.items ?? []).filter((b) => b.available !== null);
  const leaveDaysLeft = limited.length
    ? limited.reduce((sum, b) => sum + Math.max(0, b.available ?? 0), 0)
    : null;
  // The generated client widens `[lng, lat]` tuples to number[] (D-099); the API validated them.
  const attendance = (data ?? null) as MyAttendanceResponse | null;

  const firstName = userName.split(' ')[0] ?? userName;
  return (
    <WorkerHome
      firstName={firstName}
      companyName={companyName}
      companyId={companyId}
      userId=""
      employeeCode={employeeCode}
      today={today()}
      attendance={attendance}
      workedMinutesToday={attendance?.workedMinutes ?? 0}
      leaveDaysLeft={leaveDaysLeft}
      openTasks={openTasks}
    />
  );
}
