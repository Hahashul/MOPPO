/** On hand against the reorder level, as a small bar. The numbers beside it say the same, so it is decoration. */
export function StockMeter({ onHand, reorderLevel }: { onHand: string; reorderLevel: string }) {
  const share = Number(reorderLevel) > 0 ? Math.min(Math.max(Number(onHand) / Number(reorderLevel), 0), 1) : 0;
  return (
    <span aria-hidden="true" data-slot="stock-meter" className="ml-auto block h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-muted">
      <span className="block h-full rounded-full bg-warning" style={{ width: `${share * 100}%` }} />
    </span>
  );
}
