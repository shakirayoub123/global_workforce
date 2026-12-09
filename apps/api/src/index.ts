import { serve } from '@hono/node-server';
import { app } from './app.ts';
import { startAttendanceDaysJob } from './jobs/attendance-days.ts';
import { env } from './lib/env.ts';

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`API listening on http://localhost:${info.port}`);
});

if (env.ATTENDANCE_JOB) startAttendanceDaysJob();
