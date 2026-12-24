import { notFound } from "next/navigation";
import type { ReportId } from "@/backend/modules/reports/schema";
import { queryOf } from "@/frontend/features/reports/params";
import { ReportPage } from "@/frontend/features/reports/ReportPage";

const TITLES: Partial<Record<ReportId, string>> = {
  "sales-register": "Sales register", "purchase-register": "Purchase register", "gst-summary": "GST summary", receivables: "Receivables", payables: "Payables", production: "Production output",
};

export async function generateMetadata({ params }: { params: Promise<{ report: string }> }) {
  return { title: TITLES[(await params).report as ReportId] };
}

export default async function ReportRoute({ params, searchParams }: { params: Promise<{ report: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { report } = await params;
  if (!Object.hasOwn(TITLES, report)) notFound();
  return <ReportPage report={report as ReportId} path={`/reports/${report}`} sp={queryOf(await searchParams)} />;
}
