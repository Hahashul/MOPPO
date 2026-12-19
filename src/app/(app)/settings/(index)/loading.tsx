import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { Skeleton } from "@/frontend/components/ui/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="settings">
      <div className="space-y-6">
        <Skeleton className="h-7 w-40" />
        <div className="divide-y overflow-hidden rounded-lg border bg-card">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex h-12 items-center gap-3 px-4">
              <Skeleton className="size-[18px]" />
              <Skeleton className="h-4 w-32" />
            </div>
          ))}
        </div>
      </div>
    </LoadingRegion>
  );
}
