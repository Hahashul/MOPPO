import { getSession } from "@/backend/auth/session";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { DashboardSkeleton } from "@/frontend/features/dashboard/DashboardSkeleton";

export default async function Loading() {
  const session = await getSession();
  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" />
      {session && <DashboardSkeleton role={session.role} view="money" />}
    </div>
  );
}
