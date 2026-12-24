import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { RecordTableSkeleton } from "@/frontend/components/moppo/record-table";
import { Skeleton } from "@/frontend/components/ui/skeleton";

/** Everything under the filters: chart, totals strip, rows, pager. */
export function ReportDataSkeleton({ columns = 7, chart = true }: { columns?: number; chart?: boolean }) {
  return (
    <>
      {chart && (
        <div className="mb-4 rounded-lg border bg-card p-4">
          <Skeleton className="mb-4 h-4 w-40" />
          <div className="flex h-[200px] items-end gap-3 sm:h-[240px]">
            {[60, 85, 45, 70].map((h) => (
              <Skeleton key={h} className="flex-1 rounded-b-none" style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
      )}
      <div className="mb-4 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap gap-6">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-24" />
        </div>
      </div>
      <RecordTableSkeleton columns={columns} />
      <div className="mt-4 flex justify-between">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-32" />
      </div>
    </>
  );
}

/** The shape of a report page: title, filters, totals strip, rows, pager. */
export function ReportSkeleton({ columns = 7, tabs = false }: { columns?: number; tabs?: boolean }) {
  return (
    <LoadingRegion label="report">
      <div className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        {tabs && <Skeleton className="h-9 w-64 max-w-full" />}
        <div>
          <div className="mb-4 flex flex-wrap gap-3">
            <Skeleton className="h-14 w-36" />
            <Skeleton className="h-14 w-36" />
            <Skeleton className="h-14 w-52 max-w-full" />
          </div>
          <ReportDataSkeleton columns={columns} />
        </div>
      </div>
    </LoadingRegion>
  );
}

export function HubSkeleton() {
  return (
    <LoadingRegion label="reports">
      <div className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        {[0, 1].map((s) => (
          <div key={s} className="space-y-3">
            <Skeleton className="h-4 w-24" />
            <div className="grid gap-4 sm:grid-cols-2">
              {[0, 1, 2].map((c) => (
                <div key={c} className="flex gap-3 rounded-lg border bg-card p-4">
                  <Skeleton className="size-10 rounded-lg" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-4 w-full" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}
