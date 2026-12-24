import { listAvailableReportsAction } from "@/backend/modules/reports/actions";
import { reportContext } from "@/frontend/features/reports/ReportPage";
import { Hub } from "@/frontend/features/reports/Hub";

export const metadata = { title: "Reports" };

export default async function ReportsPage() {
  await reportContext();
  const res = await listAvailableReportsAction();
  if (!res.ok) throw new Error(res.error.message);
  return <Hub available={res.data} />;
}
