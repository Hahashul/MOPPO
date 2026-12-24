"use client";

import type { CSSProperties, ReactElement } from "react";
import { ResponsiveContainer } from "recharts";
import { cn } from "cn";

// The shadcn chart kit, trimmed to what the reports use: each series maps to a --chart token,
// and the axes, grid and legend take the screen's muted colours.
export type ChartConfig = Record<string, { label: string; color: string }>;

export function ChartContainer({ config, className, children }: { config: ChartConfig; className?: string; children: ReactElement }) {
  const tokens = Object.fromEntries(Object.entries(config).map(([key, c]) => [`--color-${key}`, c.color]));
  return (
    <div
      style={tokens as CSSProperties}
      className={cn(
        "w-full min-w-0 text-xs [&_.recharts-cartesian-axis-tick-value]:fill-muted-foreground [&_.recharts-legend-item-text]:text-muted-foreground [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border",
        className,
      )}
    >
      {/* Not measured yet on the first draw. One positive side stops Recharts warning; it still draws nothing until measured. */}
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 0, height: 1 }}>
        {children}
      </ResponsiveContainer>
    </div>
  );
}
