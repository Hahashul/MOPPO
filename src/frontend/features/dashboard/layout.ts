import type { CardDef, CardPlace } from "@/backend/modules/dashboard/schema";

/** 12 columns: figures share the first row, main 8 and side 4, then halves. A card alone takes the row. */
export function span(def: Pick<CardDef, "place">, all: Pick<CardDef, "place">[]): string {
  const count = (place: CardPlace) => all.filter((c) => c.place === place).length;
  if (def.place === "figure") return count("figure") === 4 ? "col-span-6 lg:col-span-3" : count("figure") === 3 ? "col-span-4" : "col-span-6";
  if (def.place === "main") return count("side") ? "col-span-8" : "col-span-12";
  if (def.place === "side") return count("main") ? "col-span-4" : "col-span-12";
  return count("lower") === 1 ? "col-span-12" : count("lower") === 3 ? "col-span-4" : "col-span-6";
}
