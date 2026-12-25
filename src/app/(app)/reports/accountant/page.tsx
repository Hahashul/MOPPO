import { reportContext } from "@/frontend/features/reports/ReportPage";
import { AccountantReport } from "@/frontend/features/reports/AccountantReport";

export const metadata = { title: "For your accountant" };

export default async function AccountantRoute({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { today } = await reportContext();
  const { month } = await searchParams;
  return <AccountantReport month={month || undefined} thisMonth={today.slice(0, 7)} />;
}
