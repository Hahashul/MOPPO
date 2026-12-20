import { notFound } from "next/navigation";
import type { ReportId } from "@/backend/modules/reports/schema";
import { queryOf } from "@/frontend/features/reports/params";
import { ReportPage } from "@/frontend/features/reports/ReportPage";

const SCREENS: ReportId[] = ["sales-register", "purchase-register", "gst-summary", "receivables", "payables", "production"];

export default async function ReportRoute({ params, searchParams }: { params: Promise<{ report: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { report } = await params;
  if (!SCREENS.includes(report as ReportId)) notFound();
  return <ReportPage report={report as ReportId} path={`/reports/${report}`} sp={queryOf(await searchParams)} />;
}
