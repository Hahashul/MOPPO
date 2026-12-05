import { Skeleton } from "@/frontend/components/ui/skeleton";
import { RecordTableSkeleton } from "@/frontend/components/moppo/record-table";

export default function Loading() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-7 w-40" />
      <RecordTableSkeleton columns={6} />
    </div>
  );
}
