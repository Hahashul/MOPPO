import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { Skeleton } from "@/frontend/components/ui/skeleton";

/** Loading state of the invoice form and the invoice view: the header and three cards. */
export function SaleSkeleton({ label = "invoice" }: { label?: string }) {
  return (
    <LoadingRegion label={label}>
      <div className="space-y-6">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-64" />
        <Skeleton className="h-48" />
        <Skeleton className="h-40" />
      </div>
    </LoadingRegion>
  );
}
