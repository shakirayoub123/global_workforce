import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { HolidaysPanel } from '@/components/settings/holidays-panel';
import { ShiftsPanel } from '@/components/settings/shifts-panel';
import { getCurrentMembership, getMe, getServerApi } from '@/lib/api-server';

export const metadata: Metadata = { title: 'Settings' };

/** Company settings: working hours and the holiday calendar (plan §6.3, §6.4). */
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const [me, current, query] = await Promise.all([getMe(), getCurrentMembership(), searchParams]);
  if (!me || !current) redirect('/login');
  if (current.role === 'worker') redirect('/worker');

  const year = /^\d{4}$/.test(query.year ?? '') ? Number(query.year) : undefined;
  const api = await getServerApi();
  const header = { 'x-company-id': current.companyId };
  const [shiftList, holidayList] = await Promise.all([
    api.GET('/api/v1/shifts', { params: { header }, cache: 'no-store' }),
    api.GET('/api/v1/holidays', {
      params: { header, query: year ? { year } : {} },
      cache: 'no-store',
    }),
  ]);
  if (!shiftList.data) throw new Error(shiftList.error?.message ?? 'Could not load shifts');
  if (!holidayList.data) throw new Error(holidayList.error?.message ?? 'Could not load holidays');

  const canEdit = current.role === 'admin';

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Working hours and holidays for {current.companyName}. Lateness, half days and absences are
          worked out from these.
          {!canEdit && ' Only admins can change them.'}
        </p>
      </div>
      <ShiftsPanel companyId={current.companyId} shifts={shiftList.data.items} canEdit={canEdit} />
      <HolidaysPanel
        companyId={current.companyId}
        year={holidayList.data.year}
        holidays={holidayList.data.items}
        canEdit={canEdit}
      />
    </div>
  );
}
