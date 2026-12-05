import { cn } from "cn";

type Stock = { onHand: string; reorderLevel: { toString(): string } };

/** "out" at or below 0; "low" at or below a set reorder level; else null (owner rule, Dec 2026). */
export function stockLevel(item: Stock): "out" | "low" | null {
  const onHand = Number(item.onHand);
  const reorder = Number(item.reorderLevel.toString());
  if (onHand <= 0) return "out";
  if (reorder > 0 && onHand <= reorder) return "low";
  return null;
}

export function StockMarker({ item, className }: { item: Stock; className?: string }) {
  const level = stockLevel(item);
  if (level === "out") return <span className={cn("text-destructive", className)}>Out of stock</span>;
  if (level === "low") return <span className={cn("text-warning", className)}>Low stock</span>;
  return null;
}
