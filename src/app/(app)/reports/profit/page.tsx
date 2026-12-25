import { profitReportAction } from "@/backend/modules/reports/actions";
import { ProfitReportPage } from "@/frontend/features/reports/ProfitReport";
import { managerOnly } from "../../purchases/manager-only";

export const metadata = { title: "Gross profit" };

export default async function ProfitRoute({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await managerOnly();
  const { from, to } = await searchParams;
  return <ProfitReportPage result={await profitReportAction({ from: from || undefined, to: to || undefined })} />;
}
