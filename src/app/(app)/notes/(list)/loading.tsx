import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTableSkeleton } from "@/frontend/components/moppo/record-table";

export default function Loading() {
  return (
    <div className="space-y-6">
      <PageHeader title="Credit & debit notes" />
      <LoadingRegion label="notes">
        <RecordTableSkeleton columns={8} />
      </LoadingRegion>
    </div>
  );
}
