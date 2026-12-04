/** "₹1,234.50" for a Decimal or decimal string; formatting only, no arithmetic. */
export function formatMoney(value: { toString(): string } | null | undefined) {
  const n = Number(value?.toString());
  if (!Number.isFinite(n)) return "₹0.00";
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
