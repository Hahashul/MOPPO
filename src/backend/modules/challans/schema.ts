import { z } from "zod";
import { isoDate } from "@/backend/lib/date";
import type { ServiceResult } from "@/backend/lib/result";
import { lineInput, type Amounts, type PostalAddress, type Registration, type SaleError, type SupplyKind, type Totals } from "@/backend/modules/sales/schema";

// Delivery challans (batch 14): goods that leave without a sale invoice. No stock, money or GST effect.
// Lines are priced like invoice lines (the declared value), so errors are the sales ones.

export type ChallanResult<T> = ServiceResult<T, SaleError>;
export const CHALLAN_PAGE_SIZE = 25;
export const CHALLAN_PURPOSES = ["JOB_WORK", "SAMPLE", "ON_APPROVAL", "SUPPLIER_RETURN", "INVOICE_LATER"] as const;
export type ChallanPurpose = (typeof CHALLAN_PURPOSES)[number];
export type ChallanStatus = "OPEN" | "RETURNED" | "INVOICED" | "CANCELLED";

const id = z.string({ message: "Choose a challan." }).trim().min(1, "Choose a challan.").max(40, "Choose a challan.");
const version = z.number({ message: "Send the version you loaded." }).int().min(1);
const text = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer.`).default("");

export const saveChallanInput = z
  .object({
    // An existing one: id + version. A new one: requestId, made once per intended challan.
    id: id.optional(),
    version: version.optional(),
    requestId: z.uuid({ message: "requestId must be a UUID made once per new challan." }).optional(),
    contactId: z.string().trim().max(40, "Choose who the goods go to.").default(""),
    purpose: z.enum(CHALLAN_PURPOSES, { message: "Choose why the goods are leaving." }),
    challanDate: z.string().trim().default("").refine((v) => v === "" || isoDate(v), "Enter a valid date."),
    buyerStateCode: z.string().trim().regex(/^\d{2}$/, "Choose the state.").optional(),
    vehicle: text(30),
    transporter: text(120),
    note: text(500),
    lines: z.array(lineInput),
    dryRun: z.boolean().default(false),
  })
  .superRefine((v, c) => {
    if (v.dryRun) return;
    const bad = (path: string, message: string) => c.addIssue({ code: "custom", path: [path], message });
    if (!v.contactId) bad("contactId", "Choose who the goods go to.");
    if (!v.challanDate) bad("challanDate", "Enter the challan date.");
    if (v.id && v.version === undefined) bad("version", "Send the version you loaded.");
    if (!v.id && !v.requestId) bad("requestId", "requestId must be a UUID made once per new challan.");
  });
export type SaveChallanInput = z.input<typeof saveChallanInput>;

// `returned` is the total that has come back so far for that line, not this trip's: a retry can't count twice.
export const challanReturnInput = z.object({
  id,
  version,
  lines: z
    .array(z.object({ lineNo: z.number().int().min(1), returned: z.string().trim().regex(/^\d{1,9}(\.\d{1,3})?$/, "Enter the quantity that came back.") }))
    .min(1, "Enter the quantity that came back.")
    .max(200),
});
export type ChallanReturnInput = z.input<typeof challanReturnInput>;

export const challanStepInput = z.object({ id, version }); // cancel, make invoice
export type ChallanStepInput = z.input<typeof challanStepInput>;

export const listChallansInput = z.object({
  q: z.string().trim().max(100).optional().catch(undefined), // number or name
  status: z.enum(["all", "OPEN", "RETURNED", "INVOICED", "CANCELLED"]).default("all").catch("all"),
  purpose: z.enum(CHALLAN_PURPOSES).optional().catch(undefined),
  contactId: z.string().trim().max(40).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1).catch(1),
});
export type ListChallansInput = z.input<typeof listChallansInput>;

// E-way bill number on an invoice, note or challan. 12 or 14 digits (spaces ignored); blank clears both.
export const ewayBillInput = z.object({
  doc: z.enum(["SALE", "NOTE", "CHALLAN"]),
  id: z.string().trim().min(1, "Choose a document.").max(40, "Choose a document."),
  ewayBillNo: z
    .string()
    .transform((v) => v.replace(/\s/g, ""))
    .refine((v) => v === "" || /^(\d{12}|\d{14})$/.test(v), "An e-way bill number is 12 or 14 digits."),
  ewayBillDate: z.string().trim().default("").refine((v) => v === "" || isoDate(v), "Enter a valid e-way bill date."),
});
export type EwayBillInput = z.input<typeof ewayBillInput>;
export type EwayBill = { number: string | null; date: string | null };

export type ChallanListRow = {
  id: string; number: string; purpose: ChallanPurpose; status: ChallanStatus; challanDate: string; contactId: string; buyerName: string; total: string;
};
export type ChallanList = { rows: ChallanListRow[]; total: number; page: number; pageSize: number };

export type ChallanView = {
  id: string;
  number: string;
  purpose: ChallanPurpose;
  status: ChallanStatus;
  version: number;
  challanDate: string;
  supplyType: SupplyKind;
  vehicle: string | null;
  transporter: string | null;
  note: string | null;
  buyer: {
    contactId: string; name: string; gstin: string | null; stateCode: string | null; stateName: string | null;
    address: PostalAddress | null; contactPhone: string | null;
  };
  seller: {
    name: string; gstin: string | null; stateCode: string | null; stateName: string | null; registration: Registration | null;
    addressLine: string | null; city: string | null; pincode: string | null; phone: string | null; email: string | null;
  };
  lines: (Amounts & {
    lineNo: number; itemId: string; itemName: string; hsn: string | null; unitName: string;
    quantity: string; returned: string; unitPrice: string; taxRate: string;
  })[];
  totals: Totals;
  ewayBill: EwayBill & { mayBeNeeded: boolean };
  invoice: { id: string; number: string | null; status: "DRAFT" | "ISSUED" } | null; // the live invoice made from it
  can: { edit: boolean; recordReturn: boolean; cancel: boolean; makeInvoice: boolean };
};

export type ChallanPreview = {
  supplyType: SupplyKind; supplyTypeKnown: boolean; lines: (Amounts & { lineNo: number; unitPrice: string; taxRate: string })[]; totals: Totals;
  ewayBillMayBeNeeded: boolean;
};
export type SaveChallanResult = { challan: ChallanView | null; preview: ChallanPreview | null; changed: boolean; replayed: boolean };
