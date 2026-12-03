import { healthResponseSchema } from '@workforce/validators';

// Always check the API at request time, never at build time.
export const dynamic = 'force-dynamic';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';

async function getApiStatus(): Promise<'ok' | 'unreachable'> {
  try {
    const res = await fetch(`${API_URL}/api/v1/health`, { cache: 'no-store' });
    if (!res.ok) return 'unreachable';
    const parsed = healthResponseSchema.safeParse(await res.json());
    return parsed.success ? 'ok' : 'unreachable';
  } catch {
    return 'unreachable';
  }
}

export default async function Home() {
  const status = await getApiStatus();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-2 p-8">
      <h1 className="text-2xl font-semibold">Workforce</h1>
      <p className="text-muted-foreground">API: {status}</p>
    </main>
  );
}
