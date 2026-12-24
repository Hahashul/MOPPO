import { listAvailableReportsAction } from "@/backend/modules/reports/actions";
import type { ReportId } from "@/backend/modules/reports/schema";
import { queryOf } from "@/frontend/features/reports/params";
import { ReportPage } from "@/frontend/features/reports/ReportPage";
import { StockTabs } from "@/frontend/features/reports/StockTabs";
import { STOCK_TABS } from "@/frontend/features/reports/stock-tabs";

export const metadata = { title: "Stock value and movement" };

export default async function StockReportRoute({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = queryOf(await searchParams);
  const available = await listAvailableReportsAction();
  const can = available.ok ? available.data : ([] as ReportId[]);
  const tabs = STOCK_TABS.filter((t) => can.includes(t.report));
  // The default is the first tab this role may open; a tab it may not open falls back to it.
  const tab = tabs.find((t) => t.value === sp.tab) ?? tabs[0] ?? STOCK_TABS[1];
  return (
    <ReportPage
      report={tab.report}
      path="/reports/stock"
      sp={{ ...sp, tab: tab.value }}
      title="Stock value and movement"
      caption="Stock on hand, what moved, and what is below its reorder level."
      tabs={<StockTabs value={tab.value} tabs={tabs} />}
    />
  );
}
