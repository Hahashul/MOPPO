import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { Skeleton } from "@/frontend/components/ui/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="old balances">
      <div className="space-y-6">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-24" />
      </div>
    </LoadingRegion>
  );
}
