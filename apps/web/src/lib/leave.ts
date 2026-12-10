import type { Leave } from '@workforce/validators';

const dateFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC', // calendar dates, not instants
});

const fmt = (date: string) => dateFormat.format(new Date(`${date}T00:00:00Z`));

/** "3 Dec", "3 Dec (half)" or "3 Dec – 7 Dec". */
export function leaveDates(l: Pick<Leave, 'from' | 'to' | 'halfDay'>): string {
  if (l.halfDay) return `${fmt(l.from)} (half day)`;
  return l.from === l.to ? fmt(l.from) : `${fmt(l.from)} – ${fmt(l.to)}`;
}

/** "1 day", "0.5 day", "4.5 days". */
export const leaveDays = (days: number) => `${days} ${Math.abs(days) <= 1 ? 'day' : 'days'}`;
