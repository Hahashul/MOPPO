import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { RecordTableSkeleton } from "@/frontend/components/moppo/record-table";

export default function Loading() {
  return (
    <LoadingRegion label="custom fields">
      <div className="space-y-6">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-8 w-72 max-w-full" />
        <RecordTableSkeleton columns={4} />
      </div>
    </LoadingRegion>
  );
}
