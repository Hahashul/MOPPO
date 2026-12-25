import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTableSkeleton } from "@/frontend/components/moppo/record-table";

export default function Loading() {
  return (
    <div className="space-y-6">
      <PageHeader title="Supplier returns" />
      <LoadingRegion label="supplier returns">
        <RecordTableSkeleton columns={7} />
      </LoadingRegion>
    </div>
  );
}
