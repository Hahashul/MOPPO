/** Low stock: on hand at or below the reorder level (both decimal strings or Decimals). */
export function isLowStock(item: { onHand: string; reorderLevel: { toString(): string } }) {
  return Number(item.onHand) <= Number(item.reorderLevel.toString());
}

/** "₹1,234.50" for a Decimal or decimal string; formatting only, no arithmetic. */
export function formatMoney(value: { toString(): string } | null | undefined) {
  const n = Number(value?.toString());
  if (!Number.isFinite(n)) return "₹0.00";
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
