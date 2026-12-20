import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getSession } from "@/backend/auth/session";
import { REPORT_IDS, type ReportId } from "@/backend/modules/reports/schema";
import { queryOf } from "@/frontend/features/reports/params";
import { PrintReport, printTitle } from "@/frontend/features/reports/PrintReport";

type Props = { params: Promise<{ report: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { report } = await params;
  if (!REPORT_IDS.includes(report as ReportId)) return {};
  return { title: printTitle(report as ReportId, queryOf(await searchParams)) };
}

export default async function PrintRoute({ params, searchParams }: Props) {
  const { report } = await params;
  if (!REPORT_IDS.includes(report as ReportId)) notFound();
  const session = await getSession();
  if (!session) redirect("/login");
  return <PrintReport report={report as ReportId} sp={queryOf(await searchParams)} companyId={session.companyId} />;
}
