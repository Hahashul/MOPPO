import { cn } from "cn";

type Stock = { onHand: string; reorderLevel: { toString(): string } };

/** "Out of stock" at or below 0; "Low stock" at or below a set reorder level; else "In stock" (owner rule, Dec 2026). */
export function StockMarker({ item, className }: { item: Stock; className?: string }) {
  const onHand = Number(item.onHand);
  const reorder = Number(item.reorderLevel.toString());
  if (onHand <= 0) return <span className={cn("text-destructive", className)}>Out of stock</span>;
  if (reorder > 0 && onHand <= reorder) return <span className={cn("text-warning", className)}>Low stock</span>;
  return <span className={cn("text-success", className)}>In stock</span>;
}
