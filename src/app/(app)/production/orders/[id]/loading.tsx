import { Skeleton } from "@/frontend/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="space-y-6" aria-label="Loading">
      <Skeleton className="h-7 w-48" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </div>
    </div>
  );
}
