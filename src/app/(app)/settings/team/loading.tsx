import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { Card, CardContent, CardHeader } from "@/frontend/components/ui/card";
import { Skeleton } from "@/frontend/components/ui/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="team">
      <div className="space-y-6">
        <Skeleton className="h-8 w-40" />
        <div className="rounded-lg border bg-card">
          <div className="h-10 border-b" />
          {[0, 1, 2].map((r) => (
            <div key={r} className="flex h-12 items-center gap-6 border-b px-4 last:border-b-0">
              {[0, 1, 2, 3].map((c) => (
                <Skeleton key={c} className="h-4 flex-1" />
              ))}
            </div>
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <Card key={i}>
              <CardHeader>
                <Skeleton className="h-4 w-40" />
              </CardHeader>
              <CardContent className="space-y-3">
                <Skeleton className="h-4" />
                <Skeleton className="h-4" />
                <Skeleton className="h-4" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </LoadingRegion>
  );
}
