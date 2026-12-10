import type { LucideIcon } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

/** KPI tile. `value` is null until the module behind it exists. `tone` is a chart colour (1–5). */
export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number | null;
  hint: string;
  icon: LucideIcon;
  tone: 1 | 2 | 3 | 4 | 5;
}) {
  const color = `var(--chart-${tone})`;
  return (
    <Card>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <div
            className="flex size-9 items-center justify-center rounded-lg"
            style={{ color, backgroundColor: `color-mix(in oklch, ${color} 12%, transparent)` }}
          >
            <Icon className="size-4.5" />
          </div>
        </div>
        <span className="block text-3xl font-semibold tracking-tight tabular-nums">
          {value ?? '—'}
        </span>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}
