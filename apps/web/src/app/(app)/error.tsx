'use client';

import { Button } from '@/components/ui/button';

/** Shown when a signed-in page fails, e.g. the API is unreachable. */
export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-center">
      <h1 className="text-lg font-semibold">Can&apos;t load this page</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        The server didn&apos;t respond. Check your connection and try again.
      </p>
      <Button variant="outline" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
