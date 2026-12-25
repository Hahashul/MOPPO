import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSession } from "@/backend/auth/session";
import { getDashboardAction } from "@/backend/modules/dashboard/actions";
import type { DashboardQuery } from "@/backend/modules/dashboard/schema";
import { moneyOverviewAction } from "@/backend/modules/money/actions";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { Button } from "@/frontend/components/ui/button";
import { DashboardBody } from "@/frontend/features/dashboard/DashboardBody";
import { DashboardSkeleton } from "@/frontend/features/dashboard/DashboardSkeleton";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<DashboardQuery> }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const q = await searchParams;
  const view = session.role === "OWNER" && q.view === "work" ? "work" : "money";

  return (
    <div className="space-y-6" data-own-motion>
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
      <Suspense fallback={<DashboardSkeleton role={session.role} view={view} />}>
        <Board companyId={session.companyId} query={q} manager={session.role !== "STAFF"} />
      </Suspense>
    </div>
  );
}

async function Board({ companyId, query, manager }: { companyId: string; query: DashboardQuery; manager: boolean }) {
  const [result, money] = await Promise.all([getDashboardAction(query), manager ? moneyOverviewAction() : null]);
  if (!result.ok) throw new Error(result.error.message);
  return <DashboardBody key={companyId} board={result.data} money={money?.ok ? money.data : null} />;
}
