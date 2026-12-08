// The draft form's values and how they map to the service's input and error paths.
// No money maths: amounts and totals only ever come back from the service.
import type { ItemOption, PurchaseError, PurchaseView, SupplierOption } from "@/backend/modules/purchases/schema";

export type LineItem = Pick<ItemOption, "id" | "name" | "unit" | "wholeNumbers" | "tracksStock"> & { sku?: string };

export type DraftLine = {
  key: string;
  item: LineItem | null;
  quantity: string;
  rate: string;
  discountPercent: string;
  taxRate: string;
  gstNotClaimable: boolean;
};

export type Draft = {
  supplier: SupplierOption | null;
  billNo: string;
  billDate: string;
  dueDate: string;
  supplyType: PurchaseView["supplyType"];
  note: string;
  printedTotal: string;
  /** The bill's own GST figures; "" means as worked out. */
  billCgst: string;
  billSgst: string;
  billIgst: string;
  lines: DraftLine[];
};

export const emptyLine = (key: string): DraftLine => ({ key, item: null, quantity: "", rate: "", discountPercent: "0", taxRate: "", gstNotClaimable: false });

export const NO_BILL_GST = { billCgst: "", billSgst: "", billIgst: "" };

export function toDraft(bill: PurchaseView | null, today: string): Draft {
  if (!bill) {
    return { supplier: null, billNo: "", billDate: today, dueDate: "", supplyType: "INTRA", note: "", printedTotal: "", ...NO_BILL_GST, lines: [emptyLine("l0")] };
  }
  return {
    supplier: bill.supplier,
    billNo: bill.billNo,
    billDate: bill.billDate,
    dueDate: bill.dueDate ?? "",
    supplyType: bill.supplyType,
    note: bill.note ?? "",
    // The service keeps the round-off, not the typed figure: with a round-off, the total is that figure.
    printedTotal: Number(bill.totals.roundOff) !== 0 ? Number(bill.totals.total).toFixed(2) : "",
    billCgst: bill.billCgst ? Number(bill.billCgst).toFixed(2) : "",
    billSgst: bill.billSgst ? Number(bill.billSgst).toFixed(2) : "",
    billIgst: bill.billIgst ? Number(bill.billIgst).toFixed(2) : "",
    lines: bill.lines.map((l) => ({
      key: `l${l.lineNo}`,
      item: { id: l.itemId, name: l.itemName, unit: l.unitName, wholeNumbers: l.wholeNumbers, tracksStock: l.tracksStock },
      quantity: l.quantity,
      rate: l.rate,
      discountPercent: l.discountPercent,
      taxRate: l.taxRate,
      gstNotClaimable: l.gstNotClaimable,
    })),
  };
}

export const isBlank = (l: DraftLine) => !l.item && !l.quantity.trim() && !l.rate.trim();
export const isComplete = (l: DraftLine) => Boolean(l.item && l.quantity.trim() && l.rate.trim());

export const lineInput = (l: DraftLine) => ({
  itemId: l.item?.id ?? "",
  quantity: l.quantity,
  rate: l.rate,
  discountPercent: l.discountPercent.trim() || undefined,
  taxRate: l.taxRate.trim() || undefined,
  gstNotClaimable: l.gstNotClaimable,
});

/** The service's error paths as form keys: "lines.1.rate" becomes "<that line's key>.rate". */
export function fieldErrors(error: PurchaseError, sentKeys: string[]): Record<string, string> {
  const found = error.field?.startsWith("lines.") && error.details ? error.details : error.field ? { [error.field]: error.message } : {};
  return Object.fromEntries(
    Object.entries(found).map(([path, message]) => {
      const line = /^lines\.(\d+)\.(\w+)$/.exec(path);
      return [line ? `${sentKeys[Number(line[1])]}.${line[2]}` : path, message];
    })
  );
}
