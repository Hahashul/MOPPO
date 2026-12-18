import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { Skeleton } from "@/frontend/components/ui/skeleton";

/** Loading state of the bill form and the bill view: the header and three cards. */
export function BillSkeleton() {
  return (
    <LoadingRegion label="bill">
      <div className="space-y-6">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-64" />
        <Skeleton className="h-48" />
        <Skeleton className="h-40" />
      </div>
    </LoadingRegion>
  );
}
