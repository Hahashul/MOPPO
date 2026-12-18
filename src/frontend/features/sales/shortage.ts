import type { StockCheckLine } from "@/backend/modules/sales/schema";

/** "Short of: Wire 4 m, Cable 1 kg". Plain module, so the server page and the buttons can both use it. */
export const shortOf = (shortages: StockCheckLine[]) => `Short of: ${shortages.map((s) => `${s.itemName} ${s.shortBy} ${s.unit}`).join(", ")}`;
