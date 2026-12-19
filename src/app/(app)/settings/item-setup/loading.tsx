import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { RecordTableSkeleton } from "@/frontend/components/moppo/record-table";

export default function Loading() {
  return (
    <LoadingRegion label="item types and units">
      <div className="space-y-6">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-8 w-48 max-w-full" />
        <RecordTableSkeleton columns={3} />
      </div>
    </LoadingRegion>
  );
}
