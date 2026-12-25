// The invoice form's values and how they map to the service's input and error paths.
// No money maths: amounts and totals only ever come back from the service.
import type { CustomerOption, PostalAddress, SaleError, SaleView, SellableItemOption } from "@/backend/modules/sales/schema";

export type LineItem = Pick<SellableItemOption, "id" | "name" | "unit" | "wholeNumbers" | "tracksStock"> & { onHand?: string | null };

export type DraftLine = {
  key: string;
  item: LineItem | null;
  quantity: string;
  unitPrice: string;
  taxRate: string;
};

export type Draft = {
  customer: CustomerOption | null;
  invoiceDate: string;
  /** Empty: none, so it falls due 30 days after the invoice date. */
  dueDate: string;
  /** The buyer's state, 2 digits; the customer's GSTIN overrides it. */
  buyerStateCode: string;
  note: string;
  /** Delivered somewhere else than the customer's address; null: not. */
  delivery: PostalAddress | null;
  /** Only when editing an issued invoice. */
  reason: string;
  lines: DraftLine[];
};

export const emptyLine = (key: string): DraftLine => ({ key, item: null, quantity: "", unitPrice: "", taxRate: "" });

export function toDraft(sale: SaleView | null, today: string): Draft {
  if (!sale) return { customer: null, invoiceDate: today, dueDate: "", buyerStateCode: "", note: "", delivery: null, reason: "", lines: [emptyLine("l0")] };
  const b = sale.buyer;
  return {
    customer: { id: b.contactId, name: b.name, gstin: b.gstin, stateCode: b.stateCode, stateName: b.stateName, address: b.address },
    invoiceDate: sale.invoiceDate,
    dueDate: sale.dueDate ?? "",
    buyerStateCode: b.stateCode ?? "",
    note: sale.note ?? "",
    delivery: sale.deliveryAddress,
    reason: "",
    lines: sale.lines.map((l) => ({
      key: `l${l.lineNo}`,
      item: { id: l.itemId, name: l.itemName, unit: l.unitName, wholeNumbers: l.wholeNumbers, tracksStock: l.tracksStock },
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      taxRate: l.taxRate,
    })),
  };
}

export const isBlank = (l: DraftLine) => !l.item && !l.quantity.trim() && !l.unitPrice.trim();
export const isComplete = (l: DraftLine) => Boolean(l.item && l.quantity.trim());

export const lineInput = (l: DraftLine) => ({
  itemId: l.item?.id ?? "",
  quantity: l.quantity,
  unitPrice: l.unitPrice.trim() || undefined,
  taxRate: l.taxRate.trim() || undefined,
});

/** The service's error paths as form keys: "lines.1.quantity" becomes "<that line's key>.quantity". */
export function fieldErrors(error: SaleError, sentKeys: string[]): Record<string, string> {
  const found: Record<string, string> = { ...error.details };
  if (error.field && !error.field.startsWith("lines.")) found[error.field] ??= error.message;
  return Object.fromEntries(
    Object.entries(found).map(([path, message]) => {
      const line = /^lines\.(\d+)\.(\w+)$/.exec(path);
      return [line ? `${sentKeys[Number(line[1])]}.${line[2]}` : path, message];
    })
  );
}
