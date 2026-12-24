"use client";

import dynamic from "next/dynamic";
import type { CardData } from "@/backend/modules/dashboard/schema";
import { isThisMonth, pointLabel, rupees } from "./format";

// Loaded apart from the page, like the main chart: only the owner has this card.
const ReportChart = dynamic(() => import("@/frontend/features/reports/Charts").then((m) => m.ReportChart), {
  ssr: false,
  loading: () => <div className="h-14" />,
});

/** The gross profit card's small line. A point with no costed invoice is a gap, not zero. */
export function ProfitTrend({ points, draw }: { points: CardData["gross-profit"]["points"]; draw: boolean }) {
  const known = points.filter((p) => p.value !== null);
  return (
    <ReportChart
      bare
      mini
      line
      drawIn={draw}
      title="Gross profit"
      label={`Gross profit trend, latest ${rupees(known[known.length - 1].value!)}`}
      series={["Gross profit"]}
      format="money"
      rows={points.map((p) => ({ label: pointLabel(p.date), values: [p.value === null ? null : Number(p.value)], soFar: isThisMonth(p.date) }))}
    />
  );
}
