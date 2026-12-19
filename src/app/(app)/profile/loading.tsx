import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { Card, CardContent, CardHeader } from "@/frontend/components/ui/card";
import { Skeleton } from "@/frontend/components/ui/skeleton";

export default function Loading() {
  return (
    <LoadingRegion label="profile">
      <div className="space-y-6">
        <Skeleton className="h-7 w-40" />
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          {[2, 3].map((fields) => (
            <Card key={fields}>
              <CardHeader>
                <Skeleton className="h-4 w-24" />
              </CardHeader>
              <CardContent className="space-y-5">
                {Array.from({ length: fields }, (_, i) => (
                  <Skeleton key={i} className="h-9" />
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </LoadingRegion>
  );
}
