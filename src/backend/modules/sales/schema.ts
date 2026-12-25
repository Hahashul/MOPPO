import { isSlab, SLAB_MESSAGE } from "@/backend/lib/gst-rates";
import { isoDate } from "@/backend/lib/date";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { lineTax } from "@/backend/lib/gst";
import { PLAIN_DECIMAL } from "@/backend/lib/numbers";
import { Refusal, type ServiceResult } from "@/backend/lib/result";
import { round2 } from "@/backend/lib/money";
import type { DocumentPayment } from "@/backend/modules/payments/schema";
import { inr } from "@/backend/modules/purchases/schema";
import { quantityProblem } from "@/backend/modules/stock/schema";

// The sales module's contract (T09 plan): every input and output, the error
// codes and the idempotency keys. Screens and the future Moppo agent use
// exactly these shapes.

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

// ---------- Errors ----------

export const SALE_ERROR_CODES = [
  "INVALID_INPUT",
  "DUE_BEFORE_INVOICE",
  "NUMBER_LIMIT",
  "FULLY_PAID",
  "HAS_NOTES",
  "NOT_FOUND",
  "FORBIDDEN",
  "RETRY",
  "STALE",
  "CONTACT_NOT_FOUND",
  "CONTACT_ARCHIVED",
  "ITEM_NOT_FOUND",
  "NOT_SELLABLE",
  "NOT_DRAFT",
  "NOT_ISSUED",
  "MONTH_CLOSED",
  "ALREADY_ISSUED",
  "SALE_CANCELLED",
  "REASON_REQUIRED",
  "AMEND_REASON_REQUIRED",
  "NO_CHANGE",
  "BUYER_STATE_REQUIRED",
  "TOO_MANY_LINES",
  "COMPANY_PROFILE_MISSING",
  "HAS_PAYMENTS",
  "AMEND_BELOW_PAID",
  "PAYMENT_REFUSED",
  "KEY_REUSED",
  "DATE_NOT_ALLOWED",
  "CREDIT_LIMIT",
  "WALK_IN_ARCHIVED",
  // passed on from the stock ledger
  "ITEM_ARCHIVED",
  "NOT_TRACKED",
  "WHOLE_NUMBER_REQUIRED",
  "INSUFFICIENT_STOCK",
  "NO_LOCATION",
  "KEY_REUSED",
] as const;

export type SaleError = {
  code: (typeof SALE_ERROR_CODES)[number];
  message: string; // one plain sentence: what is wrong and what to do
  field?: string; // input path, e.g. "contactId" or "lines.2.quantity"
  details?: Record<string, string>; // every bad line: path -> message
};
export type SaleResult<T> = ServiceResult<T, SaleError>;

/** Thrown inside a sale transaction to roll it back; the service returns its error. */
export class SaleRefusal extends Refusal<SaleError> {}

export const MAX_LINES = 100;
export const MAX_MONEY = new Decimal("999999999999.99"); // Decimal(14,2)
export const SALE_PAGE_SIZE = 25;

/** "Pieces can't be fractions." in the unit's plural; names already ending in s ("Pcs", "Nos") stay. */
export const wholeNumberMessage = (unit: string) =>
  `${/s$/i.test(unit) ? unit : /(x|z|ch|sh)$/i.test(unit) ? `${unit}es` : `${unit}s`} can't be fractions. Enter a whole number.`;

export function invalidFrom(issues: readonly { message: string; path: readonly PropertyKey[] }[]): SaleError {
  const [first] = issues;
  const path = (i: { path: readonly PropertyKey[] }) => i.path.map(String).join(".");
  const lineIssues = issues.filter((i) => i.path[0] === "lines" && i.path.length > 1);
  const details: Record<string, string> = {};
  for (const i of lineIssues) details[path(i)] ??= i.message;
  return refuse.invalid(first.message, first.path.length ? path(first) : undefined, lineIssues.length ? details : undefined);
}

export const refuse = {
  invalid: (message: string, field?: string, details?: Record<string, string>): SaleError => ({ code: "INVALID_INPUT", message, field, details }),
  notFound: (): SaleError => ({ code: "NOT_FOUND", message: "This invoice doesn't exist. Reload the list and try again." }),
  contactNotFound: (): SaleError => ({ code: "CONTACT_NOT_FOUND", message: "Choose a customer from the list.", field: "contactId" }),
  contactArchived: (): SaleError => ({ code: "CONTACT_ARCHIVED", message: "This customer is archived. Choose another or restore them first.", field: "contactId" }),
  stale: (): SaleError => ({ code: "STALE", message: "Someone else changed this invoice. Reload and check the changes." }),
  notDraft: (): SaleError => ({ code: "NOT_DRAFT", message: "This invoice is no longer a draft." }),
  alreadyIssued: (): SaleError => ({ code: "ALREADY_ISSUED", message: "This invoice is already issued." }),
  notIssued: (): SaleError => ({ code: "NOT_ISSUED", message: "Only an issued invoice is edited this way. Edit a draft directly." }),
  notIssuedCancel: (): SaleError => ({ code: "NOT_ISSUED", message: "Only an issued invoice can be cancelled. Discard the draft instead." }),
  cancelled: (): SaleError => ({ code: "SALE_CANCELLED", message: "This invoice is cancelled, so it can't be edited." }),
  reason: (): SaleError => ({ code: "REASON_REQUIRED", message: "Say why you are cancelling this invoice (3 to 200 characters).", field: "reason" }),
  amendReason: (): SaleError => ({ code: "AMEND_REASON_REQUIRED", message: "Say why you are changing this invoice (3 to 200 characters).", field: "reason" }),
  hasPayments: (numbers: string[], what: string): SaleError => ({
    code: "HAS_PAYMENTS", message: `This invoice has payments (${numbers.join(", ")}). ${what}`,
  }),
  belowPaid: (paid: Decimal, total: Decimal): SaleError => ({
    code: "AMEND_BELOW_PAID", message: `${inr(paid)} is already paid on this invoice, so it can't go down to ${inr(total)}. Take a payment off it first.`, field: "lines",
    details: { paid: paid.toString(), total: total.toString() },
  }),
  // A refused payment taken with the invoice: the payment's own message, on the payment field.
  payment: (e: { code: string; message: string; field?: string; details?: Record<string, string> }): SaleError => ({
    code: "PAYMENT_REFUSED", message: e.message, field: `payment.${!e.field || e.field.startsWith("allocations") ? "amount" : e.field}`, details: { paymentCode: e.code, ...e.details },
  }),
  forbidden: (message: string, field?: string): SaleError => ({ code: "FORBIDDEN", message, field }),
  keyReused: (): SaleError => ({ code: "KEY_REUSED", message: "This request id was already used for a different invoice. Start a new invoice.", field: "requestId" }),
  dateNotAllowed: (): SaleError => ({
    code: "DATE_NOT_ALLOWED", message: "Invoices are dated today or earlier in the current financial year (April to March). An owner or admin can use other dates.", field: "invoiceDate",
  }),
  monthClosed: (message: string): SaleError => ({ code: "MONTH_CLOSED", message, field: "invoiceDate" }),
  dueBeforeInvoice: (): SaleError => ({ code: "DUE_BEFORE_INVOICE", message: "The due date can't be before the invoice date.", field: "dueDate" }),
  hasNotes: (numbers: string[]): SaleError => ({
    code: "HAS_NOTES", message: `This invoice has ${numbers.join(", ")}, so it can't be edited or cancelled. Cancel the note first.`,
  }),
  fullyPaid: (): SaleError => ({ code: "FULLY_PAID", message: "This invoice is fully paid, so it can't be edited. Take a payment off it first." }),
  numberLimit: (longPrefix: boolean): SaleError => ({
    code: "NUMBER_LIMIT",
    message: longPrefix
      ? "This year already has 9,999 invoices. Set a 2-letter invoice prefix in Settings › Company, then issue again."
      : "This year's invoice numbers have reached the 16-character GST limit, so no more invoices can be issued this year.",
  }),
  walkInArchived: (): SaleError => ({ code: "WALK_IN_ARCHIVED", message: "The walk-in customer is archived. Restore it in Contacts or choose another customer.", field: "contactId" }),
  noChange: (): SaleError => ({ code: "NO_CHANGE", message: "Nothing has changed on this invoice." }),
  creditLimit: (o: OverLimit, canOverride: boolean): SaleError => ({
    code: "CREDIT_LIMIT",
    message: `This takes the customer ${inr(new Decimal(o.over))} over their credit limit of ${inr(new Decimal(o.limit))}. ${canOverride ? "Continue anyway if that is fine." : "Take a payment, or ask an owner or admin."}`,
    field: "contactId",
    details: { ...o, canOverride: canOverride ? "yes" : "no" },
  }),
  buyerState: (): SaleError => ({
    code: "BUYER_STATE_REQUIRED",
    message: "Choose the buyer's state. It decides CGST and SGST or IGST.",
    field: "buyerStateCode",
  }),
  tooManyLines: (): SaleError => ({ code: "TOO_MANY_LINES", message: `An invoice can have up to ${MAX_LINES} lines.`, field: "lines" }),
  noLines: (): SaleError => ({ code: "INVALID_INPUT", message: "Add at least one item.", field: "lines" }),
  tooLarge: (): SaleError => ({ code: "INVALID_INPUT", message: "This invoice is too large. Check the quantities and prices.", field: "lines" }),
  profileMissing: (): SaleError => ({
    code: "COMPANY_PROFILE_MISSING",
    message: "Complete your GST details in Settings › Company before issuing invoices.",
  }),
  retry: (): SaleError => ({ code: "RETRY", message: "The connection dropped before the change was saved. Try again; nothing is saved twice." }),
  busy: (): SaleError => ({ code: "RETRY", message: "The system was busy, so this change wasn't saved. Try again; nothing is saved twice." }),
};

// ---------- Idempotency keys ----------

export const REF = { SALE: "SALE", CANCEL: "SALE_CANCEL", AMEND: "SALE_AMEND", AMEND_REVERSE: "SALE_AMEND_REVERSE" } as const;

export const keys = {
  newSale: (requestId: string) => `SALE_NEW:${requestId}`,
  stockOut: (saleId: string, lineNo: number) => `${REF.SALE}:${saleId}:${lineNo}`,
  cancelBack: (saleId: string, amendCount: number, lineNo: number) => `${REF.CANCEL}:${saleId}:${amendCount}:${lineNo}`,
  amendOut: (saleId: string, amendNo: number, lineNo: number) => `${REF.AMEND}:${saleId}:${amendNo}:${lineNo}`,
  amendBack: (saleId: string, newAmendNo: number, oldLineNo: number) => `${REF.AMEND_REVERSE}:${saleId}:${newAmendNo}:${oldLineNo}`,
};

/** The line number a stock key ends in ("SALE:<id>:3" and "SALE_AMEND:<id>:2:3" both give 3). */
export const lineNoOfKey = (key: string | null) => Number(key?.split(":").pop() ?? 0);

// ---------- Field checks ----------

const decimals = (v: string) => (v.split(".")[1] ?? "").length;
const MAX_PRICE = new Decimal("999999999.99");

const id = (message: string) => z.string({ message }).trim().min(1, message).max(40, message);

const quantity = z
  .string({ message: "Enter a quantity above 0." })
  .trim()
  .superRefine((v, c) => {
    const problem = v.startsWith("-") ? "Enter a quantity above 0." : quantityProblem(v);
    if (problem) c.addIssue({ code: "custom", message: problem });
  });

const price = z
  .string({ message: "Enter a price." })
  .trim()
  .superRefine((v, c) => {
    if (!PLAIN_DECIMAL.test(v) || v.startsWith("-")) c.addIssue({ code: "custom", message: "Enter a price." });
    else if (decimals(v) > 2) c.addIssue({ code: "custom", message: "Price can have at most 2 decimals." });
    else if (new Decimal(v).gt(MAX_PRICE)) c.addIssue({ code: "custom", message: "Price is too large." });
  });

const percent = z
  .string({ message: SLAB_MESSAGE })
  .trim()
  .superRefine((v, c) => {
    if (!PLAIN_DECIMAL.test(v) || v.startsWith("-") || decimals(v) > 2 || !isSlab(v)) {
      c.addIssue({ code: "custom", message: SLAB_MESSAGE });
    }
  });

// The delivery address when it is not the customer's own. null (or all blank) clears it; left out keeps the saved one.
const part = (max: number) => z.string().trim().max(max, `Keep this to ${max} characters.`).default("");
const deliveryAddress = z.object({ line1: part(200), city: part(80), state: part(80), pincode: part(12) }).nullable().optional();

const stateCode = z.string().trim().regex(/^\d{2}$/, "Choose the buyer's state.").optional();
// Optional due date: "" clears it. Not before the invoice date: the service checks that (it sees both dates).
const dueDate = z.string().trim().refine((v) => v === "" || isoDate(v), "Enter a valid due date.");

// ---------- Write inputs ----------

export const lineInput = z.object({
  itemId: id("Choose an item."),
  quantity,
  // Left out: the item's sale price and GST rate when the line is saved. The person can change them per line.
  unitPrice: price.optional(),
  taxRate: percent.optional(),
});
export type LineInput = z.input<typeof lineInput>;

const dryRun = z.boolean().default(false);
const version = z.number({ message: "Send the version you loaded." }).int().min(1);
const note = z.string().trim().max(500, "Keep the note to 500 characters.").default("");

export const saveDraftInput = z
  .object({
    // An existing draft: id + version. A new one: requestId, made once per intended invoice.
    id: id("Choose an invoice.").optional(),
    version: version.optional(),
    requestId: z.uuid({ message: "requestId must be a UUID made once per new invoice." }).optional(),
    contactId: z.string().trim().max(40, "Choose a customer.").default(""),
    invoiceDate: z.string().trim().default("").refine((v) => v === "" || isoDate(v), "Enter a valid invoice date."),
    dueDate: dueDate.optional(), // left out: no due date when new, the saved one when editing
    // Used when the customer's GSTIN doesn't give the state; a valid GSTIN always wins.
    buyerStateCode: stateCode,
    deliveryAddress, // left out: the saved one (none when new, or when the customer changes)
    note,
    lines: z.array(lineInput),
    dryRun,
  })
  .superRefine((v, c) => {
    if (v.dryRun) return; // a preview may come before these are chosen
    const bad = (path: string, message: string) => c.addIssue({ code: "custom", path: [path], message });
    if (!v.contactId) bad("contactId", "Choose a customer.");
    if (!v.invoiceDate) bad("invoiceDate", "Enter the invoice date.");
    if (v.id && v.version === undefined) bad("version", "Send the version you loaded when saving an existing draft.");
    if (!v.id && !v.requestId) bad("requestId", "requestId must be a UUID made once per new invoice.");
  });
export type SaveDraftInput = z.input<typeof saveDraftInput>;

export const idInput = z.object({ id: id("Choose an invoice.") });
// Payment taken at the counter together with the invoice. Amount and mode are checked by the service (the payments rules).
export const payNowInput = z.object({
  amount: z.string({ message: "Enter an amount." }).trim(),
  mode: z.string({ message: "Choose how it was paid." }).trim().default("CASH"),
  reference: z.string().trim().max(60, "Keep the reference to 60 characters.").default(""),
  paidOn: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid payment date.").optional(), // default: today (India)
  accountId: id("Choose an account.").optional(), // left out: the cash or bank account that fits the mode
});
export type PayNowInput = z.input<typeof payNowInput>;

// overLimit: an owner or admin has seen the credit-limit warning and continues. Ignored for staff.
const overLimit = z.boolean().default(false);
export const issueInput = z.object({ id: id("Choose an invoice."), version, payment: payNowInput.optional(), overLimit, dryRun });
export type IssueInput = z.input<typeof issueInput>;
export const discardInput = z.object({ id: id("Choose an invoice."), version });
export type DiscardInput = z.input<typeof discardInput>;

const reasonText = z.string().trim().max(200, "Keep the reason to 200 characters.").default("");

export const cancelInput = z.object({ id: id("Choose an invoice."), version, reason: reasonText, dryRun });
export type CancelInput = z.input<typeof cancelInput>;

// What an issued invoice may change: buyer, lines, note and due date. Number and invoice date stay. A preview needs no reason yet.
export const amendInput = z.object({
  id: id("Choose an invoice."),
  version,
  reason: reasonText,
  contactId: z.string().trim().min(1, "Choose a customer.").max(40, "Choose a customer."),
  buyerStateCode: stateCode,
  deliveryAddress,
  note,
  dueDate: dueDate.optional(), // left out: the saved due date stays
  lines: z.array(lineInput),
  overLimit,
  dryRun,
});
export type AmendInput = z.input<typeof amendInput>;

// ---------- Read inputs (lenient: a mistyped URL shows the normal list) ----------

export const listSalesInput = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  status: z.enum(["all", "DRAFT", "ISSUED", "CANCELLED", "DISCARDED"]).default("all").catch("all"), // "all" leaves discarded drafts out
  payment: z.enum(["paid", "part", "unpaid", "credited"]).optional().catch(undefined), // issued invoices only
  contactId: z.string().trim().max(40).optional().catch(undefined),
  from: z.string().trim().refine(isoDate).optional().catch(undefined), // invoice date, inclusive
  to: z.string().trim().refine(isoDate).optional().catch(undefined),
  due: z.enum(["overdue"]).optional().catch(undefined),
  mine: z.literal("1").optional().catch(undefined), // the signed-in person's own; no user id is taken
  sort: z.enum(["newest", "oldest", "total_desc"]).default("newest").catch("newest"),
  page: z.coerce.number().int().min(1).default(1).catch(1),
});
export type ListSalesInput = z.input<typeof listSalesInput>;

export const lookupInput = z.object({
  q: z.string().trim().max(100).default("").catch(""),
  limit: z.coerce.number().int().min(1).max(50).default(20).catch(20),
});
export type LookupInput = z.input<typeof lookupInput>;

// ---------- Outputs ----------

type DecimalText = string; // exact decimal as text, e.g. "1182.50"
export type SupplyKind = "INTRA" | "INTER" | "NONE";
export type Registration = "REGULAR" | "COMPOSITION" | "UNREGISTERED";
type Person = { userId: string | null; name: string | null };
export type PostalAddress = { line1: string; city: string; state: string; pincode: string };

export type Amounts = { taxableAmount: DecimalText; cgst: DecimalText; sgst: DecimalText; igst: DecimalText; lineTotal: DecimalText };
export type Totals = { subtotal: DecimalText; cgst: DecimalText; sgst: DecimalText; igst: DecimalText; total: DecimalText };

export type SaleLineView = Amounts & {
  lineNo: number;
  itemId: string;
  itemName: string;
  hsn: string | null;
  unitName: string;
  quantity: DecimalText;
  unitPrice: DecimalText;
  taxRate: DecimalText;
  tracksStock: boolean; // the item's type now; false: "Service - no stock change"
  wholeNumbers: boolean; // the unit now; step the quantity by 1
  returned: DecimalText; // quantity on active credit notes, "0" when none
  onHand: DecimalText | null; // drafts only, tracked items only
  shortBy: DecimalText | null; // drafts only: "0"-free, null when enough
};

export type SaleView = {
  id: string;
  status: "DRAFT" | "ISSUED" | "CANCELLED";
  number: string | null; // null for a draft and a discarded draft
  version: number;
  invoiceDate: string; // YYYY-MM-DD
  dueDate: string | null; // the due date the invoice was given, null: none
  dueDay: string; // the day it falls due: the due date, else 30 days after the invoice date
  overdue: boolean; // issued, money still owed, and past the due day (India date)
  closed: string | null; // why its GST month is closed (no issue, edit or cancel), else null
  supplyType: SupplyKind; // NONE: bill of supply
  supplyTypeKnown: boolean; // false: a draft for a Regular business with no buyer state yet (taxes are provisional)
  billOfSupply: boolean;
  billOfSupplyStatement: string | null; // print this on a bill of supply
  note: string | null;
  buyer: {
    contactId: string; name: string; gstin: string | null; stateCode: string | null; stateName: string | null;
    // A draft shows the customer's saved ones; an issued invoice shows what it froze (null on old invoices).
    address: PostalAddress | null;
    phone: string | null;
    contactPhone: string | null; // the customer's phone as saved now, for WhatsApp
  };
  deliveryAddress: PostalAddress | null; // null: deliver to the customer's address
  challan: { id: string; number: string } | null; // the delivery challan it was made from
  ewayBill: { number: string | null; date: string | null; mayBeNeeded: boolean }; // save with setEwayBillAction
  reverseCharge: boolean; // always false for now
  warnings: string[]; // drafts only; they never block
  bank: { name: string; bankName: string | null; accountNumber: string | null; ifsc: string | null } | null; // the account marked "Show on invoice"
  seller: {
    name: string;
    gstin: string | null;
    stateCode: string | null;
    stateName: string | null;
    registration: Registration | null;
    addressLine: string | null;
    city: string | null;
    pincode: string | null;
    phone: string | null;
    email: string | null;
    footer: string | null; // invoice footer text from company settings
  };
  totals: Totals;
  paid: DecimalText; // the active payments on it
  credited: DecimalText; // taken off by credit notes
  debitNotes: DecimalText; // added by debit notes
  due: DecimalText; // total + debitNotes - paid - credited, never below 0
  payments: DocumentPayment[];
  notes: { id: string; number: string; kind: "SALE_CREDIT" | "SALE_DEBIT"; date: string; total: DecimalText; cancelled: boolean }[];
  lines: SaleLineView[];
  stock: {
    lineNo: number;
    itemId: string;
    itemName: string;
    kind: "SOLD" | "AMENDED_BACK" | "AMENDED_OUT" | "CANCELLED" | "RETURNED" | "RETURN_CANCELLED";
    quantity: DecimalText; // signed, as in the ledger
    unit: string;
    createdAt: string;
  }[];
  history: { event: "CREATED" | "ISSUED" | "AMENDED" | "CANCELLED" | "DISCARDED" | "CREDIT_NOTE" | "DEBIT_NOTE" | "NOTE_CANCELLED"; at: string; by: Person; detail: string | null }[];
  amended: { count: number; at: string; by: Person; reason: string | null } | null; // null: never amended
  cancelReason: string | null;
  createdBy: Person;
  source: "USER" | "AGENT";
  agentId: string | null;
  companyComplete: boolean; // false: issuing is refused until Settings > Company is completed
  can: { edit: boolean; issue: boolean; discard: boolean; amend: boolean; cancel: boolean; print: boolean; pay: boolean; correct: boolean }; // correct: "Return or correct"
};

/** What a draft or an edit would be worth: the dry run of a save. */
export type SalePreview = {
  supplyType: SupplyKind;
  supplyTypeKnown: boolean;
  buyerStateCode: string | null;
  lines: (Amounts & { lineNo: number; unitPrice: DecimalText; taxRate: DecimalText })[];
  totals: Totals;
  warnings: string[];
};

export type SaveResult = {
  sale: SaleView | null; // null for a dry run
  preview: SalePreview | null; // only for a dry run
  changed: boolean; // false: the same values again, nothing was written
  replayed: boolean; // true: a retry of a create that had already saved
};

/** Stock for one item across the invoice (or across an edit): what is needed, what is on hand, and the shortage. */
export type StockCheckLine = {
  itemId: string;
  itemName: string;
  unit: string;
  lineNos: number[];
  needed: DecimalText; // issue: total quantity sold; edit: quantity needed beyond what this invoice already holds
  onHand: DecimalText;
  onHandAfter: DecimalText;
  shortBy: DecimalText; // "0" when enough
};

export type OverLimit = { limit: string; over: string }; // past the customer's credit limit by `over`

export type IssuePreview = {
  ok: boolean; // false: there is a shortage or another reason to refuse
  lines: StockCheckLine[];
  shortages: StockCheckLine[];
  totals: Totals;
  warnings: string[];
  creditLimit: OverLimit | null; // before any "Paid now", which lowers `over` by its amount
};

export type WalkIn = { id: string; name: string; gstin: null; stateCode: string | null; stateName: string | null };

export type IssueResult = {
  sale: SaleView; // unchanged on a dry run; with a payment it already shows paid and due
  lines: StockCheckLine[];
  replayed: boolean;
};

export type AmendPreview = {
  ok: boolean;
  noChange: boolean;
  supplyTypeBefore: SupplyKind;
  supplyTypeAfter: SupplyKind;
  totalsBefore: Totals;
  totalsAfter: Totals;
  lines: SalePreview["lines"];
  stock: StockCheckLine[]; // net stock effect per item: needed = new quantity less the quantity this invoice holds
  shortages: StockCheckLine[];
  creditLimit: OverLimit | null;
  warnings: string[];
};

export type AmendResult = {
  sale: SaleView;
  totalsBefore: Totals;
  totalsAfter: Totals;
  stock: StockCheckLine[];
  replayed: false;
};

export type CancelResult = {
  sale: SaleView;
  stock: { itemId: string; itemName: string; unit: string; quantity: DecimalText; onHandAfter: DecimalText | null }[]; // quantity coming back in
  replayed: boolean;
};

export type SaleRow = {
  id: string;
  status: "DRAFT" | "ISSUED" | "CANCELLED";
  number: string | null;
  contactId: string;
  buyerName: string;
  invoiceDate: string;
  total: DecimalText;
  amended: boolean;
  paid: DecimalText; // the active payments on it; above 0 and below total: part-paid
  due: DecimalText; // total + debit notes - paid - credited, never below 0
  dueDay: string; // the due date, else 30 days after the invoice date
  overdue: boolean; // issued, money still owed, past the due day
  can: { amend: boolean; cancel: boolean }; // the row menu: same rules as SaleView.can
  payment: "paid" | "part" | "unpaid" | "credited" | null; // null unless issued; "credited": nothing due and no money paid
  daysLate: number; // days after dueDay, 0 when not overdue
  buyerPhone: string | null; // the customer's phone as saved now
};
export type SaleList = {
  rows: SaleRow[];
  total: number;
  page: number;
  pageCount: number;
  can: { cancel: boolean }; // owner or admin: show "Cancel invoice"
  oldBalances: number; // with the overdue filter: old balances also overdue, not listed here (0 otherwise)
};

export type CustomerOption = { id: string; name: string; gstin: string | null; stateCode: string | null; stateName: string | null; address?: PostalAddress | null };
export type SellableItemOption = {
  id: string;
  name: string;
  sku: string;
  unit: string;
  wholeNumbers: boolean;
  salePrice: DecimalText;
  taxRate: DecimalText;
  tracksStock: boolean;
  onHand: DecimalText | null; // null for a service
};

// ---------- Pure helpers ----------

/** What the invoice is missing about the customer. Warnings only: nothing is refused. */
export function buyerWarnings(b: {
  gstin: string | null; address: PostalAddress | null; subtotal: Decimal; stateCode: string | null; deliveryStateCode: string | null;
}): string[] {
  const out: string[] = [];
  if (!b.address?.line1 && !b.address?.city) {
    if (b.gstin) out.push("This customer has a GSTIN but no address. Add it before you issue.");
    else if (b.subtotal.gte(50000)) out.push("Invoices of ₹50,000 or more need the customer's address, even without a GSTIN.");
  }
  if (b.stateCode && b.deliveryStateCode && b.stateCode !== b.deliveryStateCode) out.push("Delivery is in another state. Check the GST with your accountant.");
  return out;
}

export type PricedLine = { taxable: Decimal; cgst: Decimal; sgst: Decimal; igst: Decimal; total: Decimal; taxRate: Decimal; unitPrice: Decimal };
export type PricedSale = { lines: PricedLine[]; subtotal: Decimal; cgst: Decimal; sgst: Decimal; igst: Decimal; total: Decimal };

/**
 * Works out every line, then the invoice as sums of the lines (no discount, no
 * round-off). Taxable = round2(quantity x price). Same state splits the tax into
 * CGST and SGST, other state is IGST, and a bill of supply (NONE) has no tax.
 */
export function priceSale(lines: { quantity: Decimal; unitPrice: Decimal; taxRate: Decimal }[], supply: SupplyKind): PricedSale {
  const zero = new Decimal(0);
  const priced = lines.map((l) => {
    const taxable = round2(l.quantity.mul(l.unitPrice));
    const tax = supply === "NONE" ? { cgst: zero, sgst: zero, igst: zero } : lineTax(taxable, l.taxRate, supply);
    return { taxable, ...tax, total: taxable.plus(tax.cgst).plus(tax.sgst).plus(tax.igst), taxRate: l.taxRate, unitPrice: l.unitPrice };
  });
  const sum = (pick: (l: PricedLine) => Decimal) => priced.reduce((s, l) => s.plus(pick(l)), zero);
  return { lines: priced, subtotal: sum((l) => l.taxable), cgst: sum((l) => l.cgst), sgst: sum((l) => l.sgst), igst: sum((l) => l.igst), total: sum((l) => l.total) };
}
