"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, LabelList, Legend, Tooltip, XAxis, YAxis } from "recharts";
import { useSliding } from "@/frontend/components/moppo/slide";
import { ChartContainer, type ChartConfig } from "@/frontend/components/ui/chart";
import { cn } from "cn";
import { chartColor, type ChartMeaning } from "./chart-colors";
import { axisMoney, fullCount, fullMoney, fullQty } from "./chart-format";

export type ChartRow = { label: string; values: number[]; href?: string };
type ShapeProps = { index?: number; x?: number; y?: number; width?: number; height?: number; fill?: string; payload?: { label?: string; href?: string } };

type Props = {
  title: string;
  /** The headline for screen readers, with the numbers that matter. */
  label: string;
  rows: ChartRow[];
  series: string[];
  horizontal?: boolean;
  format: "money" | "count" | "qty";
  unit?: string;
  /** Muted text in the chart's place when there is nothing to draw. */
  empty?: string;
  note?: string;
  /** What the first series is, for its colour. */
  meaning?: ChartMeaning;
  /** Chart only: no frame, title or legend. The caller draws its own heading (dashboard). */
  bare?: boolean;
  tall?: boolean;
  drawIn?: boolean;
  /** Which column is pointed at; the others fade. */
  active?: number | null;
  onActive?: (index: number | null) => void;
};

// A bar that opens a page is a focusable element: Tab to it, Enter to open it.
function DrillBar({ x = 0, y = 0, width = 0, height = 0, fill, payload, onOpen }: ShapeProps & { onOpen: (href: string) => void }) {
  const rect = <rect x={x} y={y} width={width} height={height} fill={fill} rx={2} />;
  const href = payload?.href;
  if (!href) return rect;
  return (
    <g
      role="link"
      tabIndex={0}
      aria-label={payload?.label}
      className="cursor-pointer outline-none focus-visible:[&>rect]:stroke-foreground focus-visible:[&>rect]:stroke-2"
      onClick={() => onOpen(href)}
      onKeyDown={(e) => e.key === "Enter" && onOpen(href)}
    >
      {rect}
    </g>
  );
}

/** A report chart: the bars, a headline for screen readers, and the same numbers as a hidden table. */
export function ReportChart({ title, label, rows, series, horizontal, format, unit, empty, note, bare, tall, drawIn = true, active, onActive, meaning = "sales" }: Props) {
  const router = useRouter();
  // Columns grow on opening (500ms), then move to new heights (320ms). A sliding period doesn't also grow.
  const sliding = useSliding();
  const [drawn, setDrawn] = useState(false);
  const keys = series.map((_, i) => `s${i}`);
  const config: ChartConfig = Object.fromEntries(series.map((name, i) => [keys[i], { label: name, color: chartColor(meaning, i) }]));
  const data = rows.map((r) => ({ label: r.label, href: r.href, ...Object.fromEntries(keys.map((k, i) => [k, r.values[i]])) }));
  const full = (n: number) => (format === "money" ? fullMoney(n) : format === "qty" ? fullQty(n, unit) : fullCount(n));
  const axis = (n: number) => (format === "money" ? axisMoney(n) : format === "qty" ? fullQty(n) : fullCount(n));
  const clip = (s: string) => (s.length > 32 ? `${s.slice(0, 31)}…` : s);

  return (
    <section className={cn("min-w-0", !bare && "rounded-lg border bg-card p-4")}>
      {!bare && <h2 className="mb-3 text-sm font-medium">{format === "qty" && unit ? `${title} (${unit})` : title}</h2>}
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="space-y-2">
          <div role="img" aria-label={label}>
            <ChartContainer config={config} className={tall ? "aspect-auto h-[280px] w-full" : "h-[200px] sm:h-[240px]"}>
              <BarChart
                data={data}
                layout={horizontal ? "vertical" : "horizontal"}
                margin={horizontal ? { left: 0, right: 96 } : { top: 8, right: 8, left: 0 }}
                onMouseMove={(s) => onActive?.(s.activeTooltipIndex == null ? null : Number(s.activeTooltipIndex))}
                onMouseLeave={() => onActive?.(null)}
              >
                {horizontal ? (
                  <>
                    <XAxis type="number" tickFormatter={axis} tickLine={false} axisLine={false} />
                    <YAxis type="category" dataKey="label" width={220} tickLine={false} axisLine={false} tickFormatter={clip} />
                  </>
                ) : (
                  <>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={8} />
                    <YAxis tickFormatter={axis} tickLine={false} axisLine={false} width={72} />
                  </>
                )}
                <Tooltip
                  cursor={false}
                  content={({ active, payload, label: name }) =>
                    active && payload?.length ? (
                      <div className="rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md">
                        <p className="font-medium">{name}</p>
                        {payload.map((p) => (
                          <p key={String(p.dataKey)} className="tabular-nums">
                            <span className="text-muted-foreground">{series[keys.indexOf(String(p.dataKey))]}: </span>
                            {full(Number(p.value))}
                          </p>
                        ))}
                      </div>
                    ) : null
                  }
                />
                {!bare && series.length > 1 && <Legend itemSorter="dataKey" formatter={(v) => <span className="text-foreground">{v}</span>} />}
                {keys.map((k) => (
                  <Bar
                    key={k}
                    dataKey={k}
                    name={series[keys.indexOf(k)]}
                    fill={`var(--color-${k})`}
                    isAnimationActive={drawIn && !sliding ? "auto" : false}
                    animationDuration={drawn ? 320 : 500}
                    animationEasing="cubic-bezier(0.16,1,0.3,1)"
                    onAnimationEnd={() => setDrawn(true)}
                    radius={horizontal ? [0, 2, 2, 0] : [2, 2, 0, 0]}
                    shape={(p: ShapeProps) => (
                      <g opacity={active == null || active === p.index ? 1 : 0.4}>
                        <DrillBar {...p} onOpen={(href) => router.push(href)} />
                      </g>
                    )}
                  >
                    {horizontal && <LabelList dataKey={k} position="right" formatter={(v) => full(Number(v))} className="fill-foreground" />}
                  </Bar>
                ))}
              </BarChart>
            </ChartContainer>
          </div>
          <table className="sr-only">
            <caption>{label}</caption>
            <thead>
              <tr>
                <th scope="col">{horizontal ? "Name" : "Period"}</th>
                {series.map((name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.label}-${i}`}>
                  <th scope="row">{r.label}</th>
                  {r.values.map((v, j) => (
                    <td key={j}>{full(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {note && <p className={cn("text-xs text-muted-foreground")}>{note}</p>}
        </div>
      )}
    </section>
  );
}
