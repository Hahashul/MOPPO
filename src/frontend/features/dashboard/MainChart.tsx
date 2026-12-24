"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import type { CardData, Dates } from "@/backend/modules/dashboard/schema";
import { Slide } from "@/frontend/components/moppo/slide";
import { Total } from "./bits";
import { chartColor } from "@/frontend/features/reports/chart-colors";
import { cardHref, isThisMonth, pointLabel, rupees } from "./format";

// Loaded apart from the page: staff never have this card, so never load the chart code.
const ReportChart = dynamic(() => import("@/frontend/features/reports/Charts").then((m) => m.ReportChart), {
  ssr: false,
  loading: () => <div className="h-[280px]" />,
});

type Props = { data: CardData["sales-collections"]; range: Dates; draw: boolean; active: number | null; onActive: (i: number | null) => void };

export function MainChart({ data, range, draw, active, onActive }: Props) {
  const totals = [
    { name: "Sales", total: data.sales, href: cardHref("sales", range), colour: chartColor("sales") },
    { name: "Collected", total: data.collected, href: cardHref("collected", range), colour: chartColor("collected") },
  ];
  return (
    <div className="space-y-3">
      <div className="flex gap-8">
        {totals.map((t) => (
          <Link key={t.name} href={t.href} className="relative z-10 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span aria-hidden="true" className="size-2 rounded-xs" style={{ background: t.colour }} />
              {t.name}
            </span>
            <Total amount={t.total} fromZero={draw} />
          </Link>
        ))}
      </div>
      <Slide from={range.from} to={range.to}>
      {data.points.length === 0 ? (
        <p className="flex h-[280px] items-center justify-center text-muted-foreground">No sales or payments in this period.</p>
      ) : (
        <ReportChart
          bare
          tall
          drawIn={draw}
          active={active}
          onActive={onActive}
          title="Sales and collections"
          label={`Sales ${rupees(data.sales)} and collections ${rupees(data.collected)}`}
          series={["Sales", "Collected"]}
          format="money"
          line
          rows={data.points.map((p) => ({ label: pointLabel(p.date), values: [Number(p.sales), Number(p.collected)], soFar: isThisMonth(p.date) }))}
        />
      )}
      </Slide>
      {data.last14 && <p className="text-xs text-muted-foreground">Last 14 days</p>}
    </div>
  );
}
