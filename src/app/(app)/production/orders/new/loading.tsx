import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { Card, CardContent, CardHeader } from "@/frontend/components/ui/card";
import { Skeleton } from "@/frontend/components/ui/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="add order">
      <div className="space-y-6">
        <Skeleton className="h-7 w-40" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <Card>
            <CardHeader>
              <Skeleton className="h-4 w-24" />
            </CardHeader>
            <CardContent className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
              <Skeleton className="h-9 sm:col-span-2" />
              <Skeleton className="h-9" />
              <Skeleton className="h-9" />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <Skeleton className="h-4 w-32" />
            </CardHeader>
            <CardContent className="space-y-3">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-3/4" />
            </CardContent>
          </Card>
        </div>
      </div>
    </LoadingRegion>
  );
}
