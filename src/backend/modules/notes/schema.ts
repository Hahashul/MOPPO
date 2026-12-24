import { Prisma } from "@prisma/client";
import { z } from "zod";
import { isoDate } from "@/backend/lib/date";
import { PLAIN_DECIMAL } from "@/backend/lib/numbers";
import { Refusal, type ServiceError, type ServiceResult } from "@/backend/lib/result";

// Customer credit and debit notes (FIX_PLAN batch 3).

export const NOTE_REF = { NOTE: "NOTE", NOTE_CANCEL: "NOTE_CANCEL" } as const;

export const keys = {
  newNote: (requestId: string) => `NOTE_NEW:${requestId}`,
  stock: (noteId: string, lineNo: number) => `${NOTE_REF.NOTE}:${noteId}:${lineNo}`,
  stockCancel: (noteId: string, lineNo: number) => `${NOTE_REF.NOTE_CANCEL}:${noteId}:${lineNo}`,
};

export const SERIES = { SALE_CREDIT: { prefix: "CN", docType: "CREDIT_NOTE" }, SALE_DEBIT: { prefix: "DN", docType: "DEBIT_NOTE" } } as const;
export const NOTE_PAGE_SIZE = 25;

export const NOTE_ERROR_CODES = [
  "INVALID_INPUT", "FORBIDDEN", "RETRY", "STALE", "NOT_FOUND", "SALE_NOT_FOUND", "NOT_ISSUED", "DATE_BEFORE_INVOICE", "DATE_IN_FUTURE",
  "MONTH_CLOSED", "TOO_LATE", "REASON_REQUIRED", "OVER_LEFT", "NOTHING_TO_SAVE", "WHOLE_NUMBER_REQUIRED", "ALREADY_CANCELLED",
  "SOLD_AGAIN", "CREDIT_USED", "WOULD_OVERPAY", "KEY_REUSED", "NUMBER_LIMIT",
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
  party: { name: string; gstin: string | null; stateCode: string | null; stateName: string | null; address: Record<string, string> | null };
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
  usedElsewhere: { saleId: string; number: string; amount: DecimalText }[];
  unused: DecimalText; // credit notes only; "0" for a debit note or a cancelled note
  stock: { itemId: string; itemName: string; unit: string; quantity: DecimalText; createdAt: string }[];
  history: { event: "CREATED" | "CANCELLED"; at: string; by: { userId: string | null; name: string | null } }[];
  createdBy: { userId: string | null; name: string | null };
  source: "USER" | "AGENT";
  agentId: string | null;
  cancelReason: string | null;
  closed: string | null; // why it can't be cancelled because of its month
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
