import { Prisma } from "@prisma/client";
import { z } from "zod";
import { isoDate } from "@/backend/lib/date";
import { PLAIN_DECIMAL } from "@/backend/lib/numbers";
import { round2 } from "@/backend/lib/money";
import { Refusal, type ServiceError, type ServiceResult } from "@/backend/lib/result";

// Customer credit and debit notes (FIX_PLAN batch 3) and supplier returns (batch 4).

export const NOTE_REF = { NOTE: "NOTE", NOTE_CANCEL: "NOTE_CANCEL" } as const;

export const keys = {
  newNote: (requestId: string) => `NOTE_NEW:${requestId}`,
  stock: (noteId: string, lineNo: number) => `${NOTE_REF.NOTE}:${noteId}:${lineNo}`,
  stockCancel: (noteId: string, lineNo: number) => `${NOTE_REF.NOTE_CANCEL}:${noteId}:${lineNo}`,
};

export const SERIES = {
  SALE_CREDIT: { prefix: "CN", docType: "CREDIT_NOTE" },
  SALE_DEBIT: { prefix: "DN", docType: "DEBIT_NOTE" },
  PURCHASE_RETURN: { prefix: "SR", docType: "SUPPLIER_RETURN" },
} as const;
export const NOTE_PAGE_SIZE = 25;

export const NOTE_ERROR_CODES = [
  "INVALID_INPUT", "FORBIDDEN", "RETRY", "STALE", "NOT_FOUND", "SALE_NOT_FOUND", "NOT_ISSUED", "DATE_BEFORE_INVOICE", "DATE_IN_FUTURE",
  "MONTH_CLOSED", "TOO_LATE", "REASON_REQUIRED", "OVER_LEFT", "NOTHING_TO_SAVE", "WHOLE_NUMBER_REQUIRED", "ALREADY_CANCELLED",
  "SOLD_AGAIN", "CREDIT_USED", "WOULD_OVERPAY", "KEY_REUSED", "NUMBER_LIMIT", "PURCHASE_NOT_FOUND", "NOT_RECEIVED", "INSUFFICIENT_STOCK",
] as const;
export type NoteError = ServiceError & { code: (typeof NOTE_ERROR_CODES)[number] };
export type NoteResult<T> = ServiceResult<T, NoteError>;
export class NoteRefusal extends Refusal<NoteError> {}

export const refuse = (code: NoteError["code"], message: string, field?: string): NoteRefusal =>
  new NoteRefusal({ code, message, ...(field ? { field } : {}) });

// ---------- Inputs ----------

const id = (message: string) => z.string({ message }).trim().min(1, message).max(40, message);
const version = z.number({ message: "Send the version you loaded." }).int().min(1);
const reason = z.string().trim().max(200, "Keep the reason to 200 characters.").default("");

/** "", "0" and left out all mean nothing. */
const figure = (places: number, message: string) =>
  z
    .string({ message })
    .trim()
    .refine((v) => v === "" || (PLAIN_DECIMAL.test(v) && !v.startsWith("-") && (v.split(".")[1] ?? "").length <= places && v.length <= 15), message)
    .optional();

export const returnFormInput = z.object({ saleId: id("Choose an invoice.") });

export const createNoteInput = z.object({
  saleId: id("Choose an invoice."),
  saleVersion: version,
  kind: z.enum(["SALE_CREDIT", "SALE_DEBIT"], { message: "Choose credit or debit note." }),
  date: z.string({ message: "Enter a date." }).trim().refine(isoDate, "Enter a valid date."),
  reason,
  requestId: z.uuid({ message: "requestId must be a UUID made once per new note." }).optional(), // needed unless dryRun
  lines: z
    .array(
      z.object({
        lineNo: z.number().int().min(1),
        good: figure(3, "Enter a quantity with up to 3 decimals."), // credit only, goods lines
        damaged: figure(3, "Enter a quantity with up to 3 decimals."), // credit only, goods lines
        amount: figure(2, "Enter an amount with up to 2 decimals."), // before GST: "No goods" (credit) or "Add" (debit)
      })
    )
    .max(100),
  dryRun: z.boolean().default(false),
});
export type CreateNoteInput = z.input<typeof createNoteInput>;

export const cancelNoteInput = z.object({ id: id("Choose a note."), version, reason, dryRun: z.boolean().default(false) });
export type CancelNoteInput = z.input<typeof cancelNoteInput>;

export const noteIdInput = z.object({ id: id("Choose a note.") });

export const listNotesInput = z.object({
  kind: z.enum(["all", "SALE_CREDIT", "SALE_DEBIT"]).default("all").catch("all"),
  q: z.string().trim().max(100).optional().catch(undefined), // note number, invoice number or customer
  contactId: z.string().trim().max(40).optional().catch(undefined),
  from: z.string().trim().refine(isoDate).optional().catch(undefined),
  to: z.string().trim().refine(isoDate).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1).catch(1),
});
export type ListNotesInput = z.input<typeof listNotesInput>;

// Supplier returns.

export const supplierFormInput = z.object({ purchaseId: id("Choose a bill.") });

const supplierNoteNo = z.string().trim().max(40, "Keep the number to 40 characters.");
const supplierNoteDate = z.string().trim().refine((v) => v === "" || isoDate(v), "Enter a valid date.");

export const createSupplierReturnInput = z
  .object({
    purchaseId: id("Choose a bill."),
    purchaseVersion: version,
    date: z.string({ message: "Enter a date." }).trim().refine(isoDate, "Enter a valid date."),
    reason,
    supplierNoteNo: supplierNoteNo.default(""), // both, or neither: it can be added later
    supplierNoteDate: supplierNoteDate.default(""),
    requestId: z.uuid({ message: "requestId must be a UUID made once per new return." }).optional(), // needed unless dryRun
    lines: z
      .array(
        z.object({
          lineNo: z.number().int().min(1),
          quantity: figure(3, "Enter a quantity with up to 3 decimals."), // sent back
          amount: figure(2, "Enter an amount with up to 2 decimals."), // before GST, "No goods": a price correction
        })
      )
      .max(100),
    dryRun: z.boolean().default(false),
  })
  .superRefine((v, c) => {
    if (!v.supplierNoteNo !== !v.supplierNoteDate) {
      c.addIssue({ code: "custom", path: [v.supplierNoteNo ? "supplierNoteDate" : "supplierNoteNo"], message: "Enter both the number and the date, or leave both empty." });
    }
  });
export type CreateSupplierReturnInput = z.input<typeof createSupplierReturnInput>;

export const supplierCreditInput = z.object({
  id: id("Choose a return."),
  version,
  supplierNoteNo: supplierNoteNo.min(1, "Enter the supplier's credit note number."),
  supplierNoteDate: z.string({ message: "Enter a date." }).trim().refine(isoDate, "Enter a valid date."),
});
export type SupplierCreditInput = z.input<typeof supplierCreditInput>;

export const listSupplierReturnsInput = z.object({
  waiting: z.boolean().default(false).catch(false),
  q: z.string().trim().max(100).optional().catch(undefined), // return number, bill number or supplier
  supplierId: z.string().trim().max(40).optional().catch(undefined),
  from: z.string().trim().refine(isoDate).optional().catch(undefined),
  to: z.string().trim().refine(isoDate).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1).catch(1),
});
export type ListSupplierReturnsInput = z.input<typeof listSupplierReturnsInput>;

// ---------- Line maths ----------

type Decimal = Prisma.Decimal;
export type Value = { taxableAmount: Decimal; cgst: Decimal; sgst: Decimal; igst: Decimal };
/** What is left to credit on an invoice line: the line, plus debit notes, less credit notes. */
export type Left = Value & { quantity: Decimal };

export function leftPerLine(
  lines: (Left & { lineNo: number })[],
  notes: { kind: string; lines: (Left & { originalLineNo: number })[] }[]
): Map<number, Left> {
  const left = new Map<number, Left>(
    lines.map((l) => [l.lineNo, { quantity: l.quantity, taxableAmount: l.taxableAmount, cgst: l.cgst, sgst: l.sgst, igst: l.igst }])
  );
  for (const n of notes) {
    const sign = n.kind === "SALE_DEBIT" ? 1 : -1;
    for (const l of n.lines) {
      const x = left.get(l.originalLineNo);
      if (!x) continue;
      for (const k of ["quantity", "taxableAmount", "cgst", "sgst", "igst"] as const) x[k] = x[k].plus(l[k].mul(sign));
    }
  }
  return left;
}

/** `part` of `of` of what is left on a line. The one taking all of it takes the last paise. */
export function shareOf(x: Value, part: Decimal, of: Decimal): Value {
  const take = (v: Decimal) => (part.eq(of) ? v : round2(v.mul(part).div(of)));
  return { taxableAmount: take(x.taxableAmount), cgst: take(x.cgst), sgst: take(x.sgst), igst: take(x.igst) };
}

// ---------- Outputs ----------

type DecimalText = string;
export type NoteKindText = "SALE_CREDIT" | "SALE_DEBIT";
export type NoteTotals = { subtotal: DecimalText; cgst: DecimalText; sgst: DecimalText; igst: DecimalText; total: DecimalText };
export type NoteAmounts = { taxableAmount: DecimalText; cgst: DecimalText; sgst: DecimalText; igst: DecimalText; total: DecimalText };

export type ReturnForm = {
  saleId: string;
  saleVersion: number;
  number: string;
  invoiceDate: string;
  buyerName: string;
  supplyType: "INTRA" | "INTER" | "NONE";
  due: DecimalText;
  minDate: string; // the earliest date a note can have
  maxDate: string; // today
  creditClosed: string | null; // why a credit note can't be made any more (a debit note still can)
  nothingToCredit: boolean;
  lines: {
    lineNo: number;
    itemId: string;
    itemName: string;
    hsn: string | null;
    unitName: string;
    wholeNumbers: boolean;
    goods: boolean; // took stock: pieces can come back. false: amount only
    quantity: DecimalText; // on the invoice
    leftQuantity: DecimalText;
    leftAmount: DecimalText; // before GST
    leftTotal: DecimalText; // with GST
    unitPrice: DecimalText;
    taxRate: DecimalText;
  }[];
};

export type NotePreview = {
  lines: (NoteAmounts & { lineNo: number; condition: "GOOD" | "DAMAGED" | "NO_GOODS"; quantity: DecimalText })[]; // lineNo: the invoice's
  totals: NoteTotals;
  dueBefore: DecimalText;
  dueAfter: DecimalText;
  customerCredit: DecimalText; // credit left over after this invoice
  backToStock: { itemId: string; itemName: string; unit: string; quantity: DecimalText }[];
};

export type CreateNoteResult = { note: NoteView | null; preview: NotePreview | null; replayed: boolean };

export type NoteView = {
  id: string;
  kind: NoteKindText;
  status: "ACTIVE" | "CANCELLED";
  number: string;
  version: number;
  date: string;
  reason: string;
  saleId: string;
  invoiceNumber: string;
  invoiceDate: string;
  contactId: string;
  party: { name: string; gstin: string | null; stateCode: string | null; stateName: string | null; address: Record<string, string> | null; phone: string | null }; // phone: as saved now
  seller: {
    name: string; gstin: string | null; stateCode: string | null; stateName: string | null; registration: string | null;
    addressLine: string | null; city: string | null; pincode: string | null; phone: string | null; email: string | null; footer: string | null;
  };
  supplyType: "INTRA" | "INTER" | "NONE";
  totals: NoteTotals;
  lines: (NoteAmounts & {
    lineNo: number; originalLineNo: number; itemId: string; itemName: string; hsn: string | null; unitName: string; quantity: DecimalText;
    unitPrice: DecimalText; taxRate: DecimalText; condition: "GOOD" | "DAMAGED" | "NO_GOODS"; unitCost: DecimalText | null; // null for staff
  })[];
  usedOnInvoice: DecimalText;
  usedElsewhere: { allocationId: string; saleId: string; number: string; amount: DecimalText }[];
  refunded: DecimalText; // credit given back in money
  unused: DecimalText; // credit notes only; "0" for a debit note or a cancelled note
  stock: { itemId: string; itemName: string; unit: string; quantity: DecimalText; createdAt: string }[];
  history: { event: "CREATED" | "CANCELLED"; at: string; by: { userId: string | null; name: string | null } }[];
  createdBy: { userId: string | null; name: string | null };
  source: "USER" | "AGENT";
  agentId: string | null;
  cancelReason: string | null;
  closed: string | null; // why it can't be cancelled because of its month
  ewayBill: { number: string | null; date: string | null }; // save with setEwayBillAction
  can: { cancel: boolean };
};

export type CancelNoteResult = {
  note: NoteView;
  stock: { itemId: string; itemName: string; unit: string; quantity: DecimalText; onHandAfter: DecimalText | null }[]; // quantity going back out
  replayed: boolean;
};

export type NoteRow = {
  id: string;
  number: string;
  kind: NoteKindText;
  status: "ACTIVE" | "CANCELLED";
  contactId: string;
  contactName: string;
  saleId: string;
  invoiceNumber: string;
  date: string;
  total: DecimalText;
  creditLeft: DecimalText; // credit notes not used yet, else "0"
};
export type NoteList = { rows: NoteRow[]; total: number; page: number; pageCount: number };

export type SupplierReturnForm = {
  purchaseId: string;
  purchaseVersion: number;
  number: string; // our bill number, PUR/...
  billNo: string;
  billDate: string;
  supplierName: string;
  supplyType: "INTRA" | "INTER";
  due: DecimalText; // what you owe on this bill
  minDate: string;
  maxDate: string;
  lines: {
    lineNo: number;
    itemId: string;
    itemName: string;
    hsn: string | null;
    unitName: string;
    wholeNumbers: boolean;
    goods: boolean; // put stock in: pieces can go back. false: amount only
    quantity: DecimalText; // billed
    leftOnBill: DecimalText; // pieces that can still be sent back
    onHand: DecimalText;
    leftAmount: DecimalText; // before GST
    leftTotal: DecimalText;
    unitPrice: DecimalText;
    taxRate: DecimalText;
  }[];
};

export type SupplierReturnTotals = NoteTotals & { roundOff: DecimalText };

export type SupplierReturnPreview = {
  lines: (NoteAmounts & { lineNo: number; condition: "GOOD" | "NO_GOODS"; quantity: DecimalText })[]; // lineNo: the bill's
  totals: SupplierReturnTotals;
  dueBefore: DecimalText;
  dueAfter: DecimalText;
  supplierCredit: DecimalText; // left over after this bill
  outOfStock: { itemId: string; itemName: string; unit: string; quantity: DecimalText }[];
};

export type CreateSupplierReturnResult = { note: SupplierReturnView | null; preview: SupplierReturnPreview | null; replayed: boolean };

export type SupplierReturnView = {
  id: string;
  status: "ACTIVE" | "CANCELLED";
  number: string;
  version: number;
  date: string;
  reason: string;
  short: boolean; // goods billed but never received
  purchaseId: string;
  purchaseNumber: string;
  billNo: string;
  billDate: string;
  supplierId: string;
  party: NoteView["party"];
  seller: NoteView["seller"]; // us
  supplyType: "INTRA" | "INTER";
  totals: SupplierReturnTotals;
  lines: (NoteAmounts & {
    lineNo: number; originalLineNo: number; itemId: string; itemName: string; hsn: string | null; unitName: string; quantity: DecimalText;
    unitPrice: DecimalText; taxRate: DecimalText; condition: "GOOD" | "SHORT" | "NO_GOODS"; unitCost: DecimalText | null; // GOOD: "Sent back"
  })[];
  usedOnBill: DecimalText;
  usedElsewhere: { allocationId: string; purchaseId: string; number: string; amount: DecimalText }[];
  refunded: DecimalText; // money the supplier sent back
  unused: DecimalText;
  stock: NoteView["stock"];
  supplierNoteNo: string | null;
  supplierNoteDate: string | null;
  gstMonth: string | null; // YYYY-MM it counts in; null: not in the GST summary yet
  waiting: boolean;
  history: NoteView["history"];
  createdBy: NoteView["createdBy"];
  source: "USER" | "AGENT";
  agentId: string | null;
  cancelReason: string | null;
  closed: string | null;
  can: { cancel: boolean; supplierNote: boolean };
};

export type CancelSupplierReturnResult = { note: SupplierReturnView; stock: CancelNoteResult["stock"]; replayed: boolean }; // quantity coming back in

export type SupplierReturnList = {
  rows: {
    id: string; number: string; status: "ACTIVE" | "CANCELLED"; supplierId: string; supplierName: string; purchaseId: string;
    purchaseNumber: string; billNo: string; date: string; total: DecimalText; short: boolean; supplierNoteNo: string | null;
    waiting: boolean; creditLeft: DecimalText;
  }[];
  total: number;
  page: number;
  pageCount: number;
};
