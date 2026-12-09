import { runDailyAttendance } from '../modules/attendance/days-service.ts';

const HOUR_MS = 60 * 60 * 1000;

async function runOnce() {
  const started = Date.now();
  try {
    const { companies, days } = await runDailyAttendance();
    console.log(
      `attendance-days: ${days} days in ${companies} companies (${Date.now() - started} ms)`,
    );
  } catch (error) {
    console.error('attendance-days failed', error);
  }
}

/**
 * The nightly attendance roll-up (plan §6.3), run hourly in this process (D-140). Each run
 * recomputes the last 3 local days of every company, so whichever hour a company's
 * midnight falls in, its yesterday is final within the hour. Returns a stop function.
 */
export function startAttendanceDaysJob(): () => void {
  const first = setTimeout(() => void runOnce(), 30_000); // after start-up settles
  const timer = setInterval(() => void runOnce(), HOUR_MS);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
