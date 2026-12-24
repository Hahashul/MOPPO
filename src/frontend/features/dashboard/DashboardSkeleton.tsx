import type { Role } from "@prisma/client";
import { cardsFor } from "@/backend/modules/dashboard/cards";
import type { CardPlace, DashboardView } from "@/backend/modules/dashboard/schema";
import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { span } from "./layout";

const HEIGHT: Record<CardPlace, string> = { figure: "h-52", main: "h-[440px]", side: "h-[440px]", lower: "h-64" };

export function DashboardSkeleton({ role, view }: { role: Role; view: DashboardView }) {
  const defs = cardsFor(role, view);
  return (
    <LoadingRegion label="dashboard">
      <div className="grid grid-cols-12 gap-4">
        {defs.map((d) => (
          <Skeleton key={d.id} className={`${span(d, defs)} ${HEIGHT[d.place]} rounded-lg`} />
        ))}
      </div>
    </LoadingRegion>
  );
}
