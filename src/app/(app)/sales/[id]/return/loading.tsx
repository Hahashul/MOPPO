import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { Skeleton } from "@/frontend/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="space-y-6">
      <PageHeader title="Return or correct" />
      <LoadingRegion label="invoice">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <Skeleton className="h-96" />
          <Skeleton className="h-48" />
        </div>
      </LoadingRegion>
    </div>
  );
}
