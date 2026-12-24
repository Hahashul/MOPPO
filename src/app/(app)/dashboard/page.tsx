import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import type { DashboardQuery } from "@/backend/modules/dashboard/schema";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { Button } from "@/frontend/components/ui/button";
import { DashboardBody } from "@/frontend/features/dashboard/DashboardBody";
import { sampleDashboard } from "@/frontend/features/dashboard/sample";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<DashboardQuery & { sample?: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const q = await searchParams;
  const view = session.role === "OWNER" && q.view === "work" ? "work" : "money";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  // SAMPLE DATA: replace with getDashboard() when the backend has it (and add the Suspense skeleton).
  // ?sample=new shows the new-company page.
  const board = sampleDashboard(session.role, view, q, today, q.sample === "new");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        action={
          <>
            <Button variant="outline" nativeButton={false} render={<Link href="/contacts/new" />}>Add contact</Button>
            <Button variant="outline" nativeButton={false} render={<Link href="/payments/new" />}>Record payment</Button>
            <Button nativeButton={false} render={<Link href="/sales/new" />}>New invoice</Button>
          </>
        }
      />
      <p role="note" className="rounded-md border border-dashed border-warning px-3 py-2 text-sm text-warning">
        Sample figures, not real data. These are not your company&apos;s numbers.
      </p>
      <DashboardBody key={`${session.companyId}-${view}`} board={board} />
    </div>
  );
}
