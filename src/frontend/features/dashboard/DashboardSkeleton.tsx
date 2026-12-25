import type { Role } from "@prisma/client";
import { cardsFor } from "@/backend/modules/dashboard/cards";
import type { CardPlace, DashboardView } from "@/backend/modules/dashboard/schema";
import { LoadingRegion } from "@/frontend/components/moppo/loading-region";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { span } from "./layout";

const HEIGHT: Record<CardPlace, string> = { figure: "h-52", main: "h-[440px]", side: "h-[440px]", lower: "h-64" };

/** The cards' shape, one block each. */
export function CardsSkeleton({ role, view }: { role: Role; view: DashboardView }) {
  // Owners and admins also get the Cash and bank card.
  const defs: { id: string; place: CardPlace }[] = [...cardsFor(role, view), ...(role === "STAFF" ? [] : [{ id: "cash-bank", place: "lower" as const }])];
  return (
    <div className="grid grid-cols-12 gap-4">
      {defs.map((d) => (
        <Skeleton key={d.id} className={`${span(d, defs)} ${HEIGHT[d.place]} rounded-lg`} />
      ))}
    </div>
  );
}

export function DashboardSkeleton({ role, view }: { role: Role; view: DashboardView }) {
  return (
    <LoadingRegion label="dashboard">
      <CardsSkeleton role={role} view={view} />
    </LoadingRegion>
  );
}
