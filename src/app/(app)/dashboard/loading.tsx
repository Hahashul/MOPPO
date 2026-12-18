import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { Card, CardContent, CardHeader } from "@/frontend/components/ui/card";
import { Skeleton } from "@/frontend/components/ui/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="dashboard">
      <div className="space-y-6">
        <Skeleton className="h-7 w-40" />
        <div className="grid gap-4 sm:grid-cols-2">
          {Array.from({ length: 2 }, (_, i) => (
            <Card key={i}>
              <CardHeader>
                <Skeleton className="h-5 w-24" />
              </CardHeader>
              <CardContent className="space-y-2">
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-4 w-32" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </LoadingRegion>
  );
}
