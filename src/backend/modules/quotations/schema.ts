import { z } from "zod";
import { isoDate } from "@/backend/lib/date";
import type { ServiceResult } from "@/backend/lib/result";
import { lineInput, type PostalAddress, type Registration, type SaleError, type SupplyKind, type Totals, type Amounts } from "@/backend/modules/sales/schema";

// Quotations (batch 12): a price offered to a customer. No stock, money or GST effect.
// Lines are priced exactly like invoice lines, so errors are the sales ones.

export type QuotationResult<T> = ServiceResult<T, SaleError>;
export const QUOTATION_PAGE_SIZE = 25;
export const QUOTATION_STATUSES = ["DRAFT", "SENT", "ACCEPTED", "LOST"] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

const id = z.string({ message: "Choose a quotation." }).trim().min(1, "Choose a quotation.").max(40, "Choose a quotation.");
const version = z.number({ message: "Send the version you loaded." }).int().min(1);
const date = (message: string) => z.string().trim().default("").refine((v) => v === "" || isoDate(v), message);

export const saveQuotationInput = z
  .object({
    // An existing one: id + version. A new one: requestId, made once per intended quotation.
    id: id.optional(),
    version: version.optional(),
    requestId: z.uuid({ message: "requestId must be a UUID made once per new quotation." }).optional(),
    contactId: z.string().trim().max(40, "Choose a customer.").default(""),
    quoteDate: date("Enter a valid date."),
    validUntil: date("Enter a valid \"valid until\" date."), // "": no end date
    buyerStateCode: z.string().trim().regex(/^\d{2}$/, "Choose the buyer's state.").optional(),
    note: z.string().trim().max(500, "Keep the note to 500 characters.").default(""),
    lines: z.array(lineInput),
    dryRun: z.boolean().default(false),
  })
  .superRefine((v, c) => {
    if (v.dryRun) return;
    const bad = (path: string, message: string) => c.addIssue({ code: "custom", path: [path], message });
    if (!v.contactId) bad("contactId", "Choose a customer.");
    if (!v.quoteDate) bad("quoteDate", "Enter the quotation date.");
    else if (v.validUntil && v.validUntil < v.quoteDate) bad("validUntil", "\"Valid until\" can't be before the quotation date.");
    if (v.id && v.version === undefined) bad("version", "Send the version you loaded.");
    if (!v.id && !v.requestId) bad("requestId", "requestId must be a UUID made once per new quotation.");
  });
export type SaveQuotationInput = z.input<typeof saveQuotationInput>;

export const quotationStatusInput = z.object({ id, version, status: z.enum(QUOTATION_STATUSES, { message: "Choose a status." }) });
export type QuotationStatusInput = z.input<typeof quotationStatusInput>;

export const makeInvoiceInput = z.object({ id, version });
export type MakeInvoiceInput = z.input<typeof makeInvoiceInput>;

export const listQuotationsInput = z.object({
  q: z.string().trim().max(100).optional().catch(undefined), // number or customer name
  status: z.enum(["all", "expired", ...QUOTATION_STATUSES]).default("all").catch("all"),
  contactId: z.string().trim().max(40).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1).catch(1),
});
export type ListQuotationsInput = z.input<typeof listQuotationsInput>;

export type QuotationListRow = {
  id: string; number: string; status: QuotationStatus; expired: boolean; quoteDate: string; validUntil: string | null;
  contactId: string; buyerName: string; total: string; invoiced: boolean;
};
export type QuotationList = { rows: QuotationListRow[]; total: number; page: number; pageSize: number };

export type QuotationView = {
  id: string;
  number: string;
  status: QuotationStatus;
  expired: boolean; // past "valid until", still draft or sent, and not invoiced
  version: number;
  quoteDate: string;
  validUntil: string | null;
  supplyType: SupplyKind;
  note: string | null;
  buyer: {
    contactId: string; name: string; gstin: string | null; stateCode: string | null; stateName: string | null;
    address: PostalAddress | null; contactPhone: string | null; // for WhatsApp
  };
  seller: {
    name: string; gstin: string | null; stateCode: string | null; stateName: string | null; registration: Registration | null;
    addressLine: string | null; city: string | null; pincode: string | null; phone: string | null; email: string | null;
  };
  lines: (Amounts & { lineNo: number; itemId: string; itemName: string; hsn: string | null; unitName: string; quantity: string; unitPrice: string; taxRate: string })[];
  totals: Totals;
  invoice: { id: string; number: string | null; status: "DRAFT" | "ISSUED" } | null; // the live invoice made from it
  can: { edit: boolean; setStatus: boolean; makeInvoice: boolean };
};

export type QuotationPreview = { supplyType: SupplyKind; supplyTypeKnown: boolean; lines: (Amounts & { lineNo: number; unitPrice: string; taxRate: string })[]; totals: Totals };
export type SaveQuotationResult = { quotation: QuotationView | null; preview: QuotationPreview | null; changed: boolean; replayed: boolean };
