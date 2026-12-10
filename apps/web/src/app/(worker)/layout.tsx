import type { ReactNode } from 'react';

/**
 * Bare, phone-first shell for the worker screens. The worker pages do their
 * own auth checks (they can be reached via a magic link `?wl=<token>` that
 * sets the `wf_worker` cookie, or via an existing PIN-login Better Auth session).
 */
export default function WorkerLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="flex min-h-svh flex-col bg-background">{children}</div>;
}
