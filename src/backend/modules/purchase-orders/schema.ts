import { z } from "zod";
import { isoDate } from "@/backend/lib/date";
import { lineInput, type PurchaseError, type PurchaseResult } from "@/backend/modules/purchases/schema";

// Purchase orders (batch 13). Owner or admin only. No stock, money or GST effect.
// Lines are priced exactly like bill lines, so errors are the purchase ones.

export type PoResult<T> = PurchaseResult<T>;
export type PoError = PurchaseError;
export const PO_PAGE_SIZE = 25;
export const PO_STATUSES = ["DRAFT", "SENT", "CLOSED", "CANCELLED"] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

const id = z.string({ message: "Choose a purchase order." }).trim().min(1, "Choose a purchase order.").max(40, "Choose a purchase order.");
const version = z.number({ message: "Send the version you loaded." }).int().min(1);
const date = (message: string) => z.string().trim().default("").refine((v) => v === "" || isoDate(v), message);

export const saveOrderInput = z
  .object({
    id: id.optional(),
    version: version.optional(),
    requestId: z.uuid({ message: "requestId must be a UUID made once per new order." }).optional(),
    supplierId: z.string().trim().max(40, "Choose a supplier.").default(""),
    orderDate: date("Enter a valid order date."),
    expectedDate: date("Enter a valid expected date."), // "": none
    supplyType: z.enum(["INTRA", "INTER"], { message: "Choose Same state or Other state." }).optional(), // only when the supplier has no GSTIN
    note: z.string().trim().max(500, "Keep the note to 500 characters.").default(""),
    lines: z.array(lineInput),
    dryRun: z.boolean().default(false),
  })
  .superRefine((v, c) => {
    if (v.dryRun) return;
    const bad = (path: string, message: string) => c.addIssue({ code: "custom", path: [path], message });
    if (!v.supplierId) bad("supplierId", "Choose a supplier.");
    if (!v.orderDate) bad("orderDate", "Enter the order date.");
    else if (v.expectedDate && v.expectedDate < v.orderDate) bad("expectedDate", "The expected date can't be before the order date.");
    if (v.id && v.version === undefined) bad("version", "Send the version you loaded.");
    if (!v.id && !v.requestId) bad("requestId", "requestId must be a UUID made once per new order.");
  });
export type SaveOrderInput = z.input<typeof saveOrderInput>;

export const orderStatusInput = z.object({ id, version, status: z.enum(PO_STATUSES, { message: "Choose a status." }) });
export type OrderStatusInput = z.input<typeof orderStatusInput>;

export const makeBillInput = z.object({ id, version });
export type MakeBillInput = z.input<typeof makeBillInput>;

export const listOrdersInput = z.object({
  q: z.string().trim().max(100).optional().catch(undefined), // number or supplier name
  status: z.enum(["all", "late", ...PO_STATUSES]).default("all").catch("all"),
  supplierId: z.string().trim().max(40).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1).catch(1),
});
export type ListOrdersInput = z.input<typeof listOrdersInput>;

export type OrderListRow = {
  id: string; number: string; status: PoStatus; late: boolean; orderDate: string; expectedDate: string | null;
  supplierId: string; supplierName: string; total: string;
};
export type OrderList = { rows: OrderListRow[]; total: number; page: number; pageSize: number };

export type OrderView = {
  id: string;
  number: string;
  status: PoStatus;
  late: boolean; // sent, past the expected date and something still to come
  version: number;
  orderDate: string;
  expectedDate: string | null;
  supplyType: "INTRA" | "INTER";
  note: string | null;
  supplier: { id: string; name: string; gstin: string | null; phone: string | null };
  company: { name: string; gstin: string | null; addressLine: string | null; city: string | null; pincode: string | null; phone: string | null; email: string | null };
  lines: {
    lineNo: number; itemId: string; itemName: string; hsn: string | null; unitName: string; quantity: string; received: string; left: string;
    rate: string; discountPercent: string; taxRate: string; taxableAmount: string; cgst: string; sgst: string; igst: string; lineTotal: string; gstNotClaimable: boolean;
  }[];
  totals: { subtotal: string; cgst: string; sgst: string; igst: string; roundOff: string; total: string };
  bills: { id: string; number: string | null; billNo: string; status: "DRAFT" | "RECEIVED" | "CANCELLED" }[];
  can: { edit: boolean; send: boolean; close: boolean; cancel: boolean; reopen: boolean; makeBill: boolean };
};

export type SaveOrderResult = {
  order: OrderView | null;
  preview: import("@/backend/modules/purchases/schema").DraftPreview | null;
  changed: boolean;
  replayed: boolean;
};
export type OnOrder = { quantity: string; orders: { id: string; number: string; supplierName: string; expectedDate: string | null; left: string }[] };
