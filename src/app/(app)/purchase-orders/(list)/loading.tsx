import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { RecordTableSkeleton } from "@/frontend/components/moppo/record-table";

export default function Loading() {
  return (
    <LoadingRegion label="purchase orders">
      <div className="space-y-6">
        <Skeleton className="h-7 w-40" />
        <RecordTableSkeleton columns={6} />
      </div>
    </LoadingRegion>
  );
}
