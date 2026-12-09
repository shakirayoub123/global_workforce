import type { HealthResponse } from '@workforce/validators';

export function getHealth(): HealthResponse {
  return { status: 'ok', time: new Date().toISOString() };
}
