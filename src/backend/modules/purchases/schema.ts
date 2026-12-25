import { isoDate } from "@/backend/lib/date";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { roundOffFor } from "@/backend/lib/money";
import { lineAmounts, type LineAmounts } from "@/backend/lib/gst";
import { PLAIN_DECIMAL } from "@/backend/lib/numbers";
import { Refusal, type ServiceResult } from "@/backend/lib/result";
import { quantityProblem } from "@/backend/modules/stock/schema";

// The purchases module's contract (T07 plan sections 3-9): every input and
// output, the error codes and the idempotency keys. Screens and the future
// Moppo agent use exactly these shapes.

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

/**
 * The first Zod issue as INVALID_INPUT with its field path; when line fields are
 * wrong, `details` maps every bad `lines.<i>.<name>` to its message.
 */
export function invalidFrom(issues: readonly { message: string; path: readonly PropertyKey[] }[]): PurchaseError {
  const [first] = issues;
  const path = (i: { path: readonly PropertyKey[] }) => i.path.map(String).join(".");
  const lineIssues = issues.filter((i) => i.path[0] === "lines" && i.path.length > 1);
  const details: Record<string, string> = {};
  for (const i of lineIssues) details[path(i)] ??= i.message;
  return refuse.invalid(first.message, first.path.length ? path(first) : undefined, lineIssues.length ? details : undefined);
}

// ---------- Errors ----------

export const PURCHASE_ERROR_CODES = [
  "INVALID_INPUT",
  "NOT_FOUND",
  "FORBIDDEN",
  "RETRY",
  "SUPPLIER_INVALID",
  "ITEM_NOT_BUYABLE",
  "DUPLICATE_BILL",
  "STALE",
  "WRONG_STATUS",
  "BILL_TOTAL_MISMATCH",
  "GST_MISMATCH",
  "TOO_MANY_LINES",
  "COMPANY_PROFILE_MISSING",
  "HAS_PAYMENTS",
  "HAS_RETURNS",
  "ANSWER_NEEDED", // old bill: say whether these goods are already in the opening stock
  // passed on from the stock ledger
  "ITEM_ARCHIVED",
  "WHOLE_NUMBER_REQUIRED",
  "INSUFFICIENT_STOCK",
  "NO_LOCATION",
  "KEY_REUSED",
] as const;

export type PurchaseError = {
  code: (typeof PURCHASE_ERROR_CODES)[number];
  message: string; // one plain sentence: what is wrong and what to do
  field?: string; // input path, e.g. "billNo" or "lines.2.quantity"
  details?: Record<string, string>; // every bad line: path -> message
};
export type PurchaseResult<T> = ServiceResult<T, PurchaseError>;

/** Thrown inside a purchase transaction to roll it back; the service returns its error. */
export class PurchaseRefusal extends Refusal<PurchaseError> {}

export const MAX_LINES = 100;
export const MAX_MONEY = new Decimal("999999999999.99"); // Decimal(14,2)

/** ₹1,18,200.00: for messages only, never for maths. */
export const inr = (d: Decimal) => `₹${d.toNumber().toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "Pieces can't be fractions." (UI_HANDOFF): the unit's name in the plural; names already ending in s ("Pcs", "Nos") stay. */
export const wholeNumberMessage = (unit: string) =>
  `${/s$/i.test(unit) ? unit : /(x|z|ch|sh)$/i.test(unit) ? `${unit}es` : `${unit}s`} can't be fractions. Enter a whole number.`;

export const refuse = {
  answerNeeded: (details: Record<string, string>): PurchaseError => ({
    code: "ANSWER_NEEDED", message: "Say whether these goods are already in your opening stock.", field: "alreadyCounted", details,
  }),
  invalid: (message: string, field?: string, details?: Record<string, string>): PurchaseError => ({ code: "INVALID_INPUT", message, field, details }),
  notFound: (): PurchaseError => ({ code: "NOT_FOUND", message: "This bill doesn't exist. Reload the list and try again." }),
  contactNotFound: (): PurchaseError => ({ code: "NOT_FOUND", message: "This contact doesn't exist. Reload the list and try again." }),
  supplier: (): PurchaseError => ({ code: "SUPPLIER_INVALID", message: "Choose an active supplier.", field: "supplierId" }),
  duplicate: (billNo: string): PurchaseError => ({
    code: "DUPLICATE_BILL",
    message: `You already entered bill ${billNo} from this supplier.`,
    field: "billNo",
  }),
  stale: (): PurchaseError => ({
    code: "STALE",
    message: "Someone else saved changes to this bill while you were editing. Reload to see them.",
  }),
  hasPayments: (numbers: string[]): PurchaseError => ({
    code: "HAS_PAYMENTS", message: `This bill has payments (${numbers.join(", ")}). Take them off the bill first.`,
  }),
  hasReturns: (numbers: string[]): PurchaseError => ({
    code: "HAS_RETURNS", message: `This bill has ${numbers.join(", ")}, so it can't be cancelled. Cancel the return first.`,
  }),
  wrongStatus: (message: string): PurchaseError => ({ code: "WRONG_STATUS", message }),
  mismatch: (computed: Decimal, printed: Decimal): PurchaseError => ({
    code: "BILL_TOTAL_MISMATCH",
    message: `Moppo works out ${inr(computed)} but the bill says ${inr(printed)}. That's more than ₹1 apart. Check quantities, rates and GST %.`,
    field: "printedTotal",
    details: { computed: computed.toString(), printed: printed.toString() },
  }),
  gstMismatch: (tax: TaxName, computed: Decimal, entered: Decimal): PurchaseError => ({
    code: "GST_MISMATCH",
    message: computed.isZero()
      ? `This bill has no ${tax.toUpperCase()}, so leave that box blank.`
      : `Moppo works out ${tax.toUpperCase()} ${inr(computed)} but you entered ${inr(entered)}. That's more than ₹1 apart. Check quantities, rates and GST %.`,
    field: BILL_TAX_FIELD[tax],
    details: { computed: computed.toString(), entered: entered.toString() },
  }),
  tooManyLines: (): PurchaseError => ({
    code: "TOO_MANY_LINES",
    message: `A bill can have up to ${MAX_LINES} lines.`,
    field: "lines",
  }),
  noLines: (): PurchaseError => ({ code: "INVALID_INPUT", message: "Add at least one item.", field: "lines" }),
  profileMissing: (): PurchaseError => ({
    code: "COMPANY_PROFILE_MISSING",
    message: "Complete your GST details in Settings › Company before receiving bills.",
  }),
  tooLarge: (): PurchaseError => ({ code: "INVALID_INPUT", message: "This bill is too large. Check the quantities and rates.", field: "lines" }),
  retry: (): PurchaseError => ({
    code: "RETRY",
    message: "The connection dropped before the change was saved. Try again; nothing is saved twice.",
  }),
  busy: (): PurchaseError => ({
    code: "RETRY",
    message: "The system was busy, so this change wasn't saved. Try again; nothing is saved twice.",
  }),
};

// ---------- Idempotency keys ----------

export const REF = { PURCHASE: "PURCHASE", CANCEL: "PURCHASE_CANCEL" } as const;

export const keys = {
  newPurchase: (requestId: string) => `PURCHASE_NEW:${requestId}`,
  stockIn: (purchaseId: string, lineNo: number) => `${REF.PURCHASE}:${purchaseId}:${lineNo}`,
  stockOut: (purchaseId: string, lineNo: number) => `${REF.CANCEL}:${purchaseId}:${lineNo}`,
};

// ---------- Field checks ----------

const decimals = (v: string) => (v.split(".")[1] ?? "").length;
// Under 10^9, so a unit cost with GST added still fits StockMovement.unitCost, Decimal(14,4).
const MAX_RATE = new Decimal("999999999.99");

const id = (message: string) => z.string({ message }).trim().min(1, message).max(40, message);

const quantity = z
  .string({ message: "Enter a quantity above 0." })
  .trim()
  .superRefine((v, c) => {
    const problem = v.startsWith("-") ? "Enter a quantity above 0." : quantityProblem(v);
    if (problem) c.addIssue({ code: "custom", message: problem });
  });

const rate = z
  .string({ message: "Enter a rate." })
  .trim()
  .superRefine((v, c) => {
    if (!PLAIN_DECIMAL.test(v) || v.startsWith("-")) c.addIssue({ code: "custom", message: "Enter a rate." });
    else if (decimals(v) > 2) c.addIssue({ code: "custom", message: "Rate can have at most 2 decimals." });
    else if (new Decimal(v).gt(MAX_RATE)) c.addIssue({ code: "custom", message: "Rate is too large." });
  });

const percent = (message: string) =>
  z
    .string({ message })
    .trim()
    .superRefine((v, c) => {
      if (!PLAIN_DECIMAL.test(v) || v.startsWith("-") || decimals(v) > 2 || new Decimal(v).gt(100)) {
        c.addIssue({ code: "custom", message });
      }
    });

const dateText = (message: string) => z.string().trim().default("").refine((v) => v === "" || isoDate(v), message);

// ---------- Write inputs ----------

export const lineInput = z.object({
  itemId: id("Choose an item."),
  quantity,
  rate,
  discountPercent: percent("Discount is 0 to 100.").default("0"),
  // Left out: the item's GST rate. The person can change it per line.
  taxRate: percent("GST is 0 to 100.").optional(),
  gstNotClaimable: z.boolean().default(false),
});
export type LineInput = z.input<typeof lineInput>;

const dryRun = z.boolean().default(false);

export const saveDraftInput = z
  .object({
    // An existing draft: id + version. A new one: requestId, made once per intended bill.
    id: id("Choose a bill.").optional(),
    version: z.number().int().min(1).optional(),
    requestId: z.uuid({ message: "requestId must be a UUID made once per new bill." }).optional(),
    supplierId: z.string().trim().max(40, "Choose a supplier.").default(""),
    billNo: z.string().trim().max(40, "Bill no. can be at most 40 characters.").default(""),
    billDate: dateText("Enter a valid bill date."),
    dueDate: dateText("Enter a valid due date."),
    // Used only when the supplier has no GSTIN (the GSTINs decide otherwise).
    supplyType: z.enum(["INTRA", "INTER"], { message: "Choose Same state or Other state." }).optional(),
    note: z.string().trim().max(500, "Keep the note to 500 characters.").default(""),
    // The total printed on the supplier's bill; a difference up to ₹1 becomes the round-off.
    printedTotal: z.string().trim().default(""),
    // GST as printed on the bill, each up to ₹1 from the worked-out figure; "" = worked out.
    billCgst: z.string().trim().default(""),
    billSgst: z.string().trim().default(""),
    billIgst: z.string().trim().default(""),
    lines: z.array(lineInput),
    dryRun,
  })
  .superRefine((v, c) => {
    const bad = (path: string, message: string) => c.addIssue({ code: "custom", path: [path], message });
    for (const field of ["printedTotal", "billCgst", "billSgst", "billIgst"] as const) {
      const text = v[field];
      if (text !== "" && (!PLAIN_DECIMAL.test(text) || text.startsWith("-") || decimals(text) > 2)) {
        bad(field, `Enter ${field === "printedTotal" ? "the total" : "the GST"} as a plain number, like 1182.50.`);
      }
    }
    if (v.dryRun) return; // a preview may come before these are typed
    if (!v.supplierId) bad("supplierId", "Choose a supplier.");
    if (!v.billNo) bad("billNo", "Enter the supplier's bill number.");
    if (!v.billDate) bad("billDate", "Enter the bill date.");
    if (v.id && v.version === undefined) bad("version", "Send the version you loaded when saving an existing draft.");
    if (!v.id && !v.requestId) bad("requestId", "requestId must be a UUID made once per new bill.");
  });
export type SaveDraftInput = z.input<typeof saveDraftInput>;

const version = z.number({ message: "Send the version you loaded." }).int().min(1);

// What is asked at the moment of receiving, for a saved draft and for "save and receive" alike.
const receiveChoices = {
  // What actually came, per bill line. A line left out came in full; less than billed makes a "Short" supplier return.
  received: z
    .array(
      z.object({
        lineNo: z.number().int().min(1),
        quantity: z
          .string({ message: "Enter what came, 0 or more." })
          .trim()
          .refine((v) => PLAIN_DECIMAL.test(v) && !v.startsWith("-") && decimals(v) <= 3 && v.length <= 15, "Enter what came, 0 or more."),
      })
    )
    .max(MAX_LINES)
    .default([]),
  // "These goods are already in my opening stock", for each line a dry run returns with an openingDate.
  alreadyCounted: z.array(z.object({ lineNo: z.number().int().min(1), counted: z.boolean({ message: "Answer yes or no." }) })).max(MAX_LINES).default([]),
  dryRun,
};

export const receiveInput = z.object({ id: id("Choose a bill."), version, ...receiveChoices });
export type ReceiveInput = z.input<typeof receiveInput>;

// A new bill saved and received in one go: `draft` is what savePurchaseDraft takes for a new bill (with requestId, no id).
export const receiveNewInput = z.object({ draft: z.record(z.string(), z.unknown()), ...receiveChoices });
export type ReceiveNewInput = Omit<z.input<typeof receiveNewInput>, "draft"> & { draft: SaveDraftInput };

export const cancelInput = z
  .object({
    id: id("Choose a bill."),
    version,
    // A preview may come before the reason is typed.
    reason: z.string().trim().max(200, "Keep the reason to 200 characters.").default(""),
    dryRun,
  })
  .superRefine((v, c) => {
    if (!v.dryRun && v.reason.length < 3) {
      c.addIssue({ code: "custom", path: ["reason"], message: "Enter a reason of at least 3 characters." });
    }
  });
export type CancelInput = z.input<typeof cancelInput>;

export const discardInput = z.object({ id: id("Choose a bill."), version });
export type DiscardInput = z.input<typeof discardInput>;

export const copyInput = z.object({
  id: id("Choose a bill."),
  requestId: z.uuid({ message: "requestId must be a UUID made once per copy." }),
});
export type CopyInput = z.input<typeof copyInput>;

// ---------- Read inputs (lenient: a mistyped URL shows the normal list) ----------

export const PURCHASE_PAGE_SIZE = 25;

export const listPurchasesInput = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  status: z.enum(["all", "DRAFT", "RECEIVED", "CANCELLED", "DISCARDED"]).default("all").catch("all"), // "all" leaves discarded drafts out
  supplierId: z.string().trim().max(40).optional().catch(undefined),
  from: z.string().trim().refine(isoDate).optional().catch(undefined), // bill date, inclusive
  to: z.string().trim().refine(isoDate).optional().catch(undefined),
  due: z.enum(["overdue", "week"]).optional().catch(undefined), // late, or late and due within 7 days
  sort: z.enum(["newest", "oldest", "total_desc"]).default("newest").catch("newest"),
  page: z.coerce.number().int().min(1).default(1).catch(1),
});
export type ListPurchasesInput = z.input<typeof listPurchasesInput>;

export const lookupInput = z.object({
  q: z.string().trim().max(100).default("").catch(""),
  limit: z.coerce.number().int().min(1).max(50).default(20).catch(20),
});
export type LookupInput = z.input<typeof lookupInput>;

// ---------- Outputs ----------

const decimalText = z.string(); // exact decimal as text, e.g. "1182.50"

export const REGISTRATIONS = ["REGULAR", "COMPOSITION", "UNREGISTERED"] as const;

export const amountsSchema = z.object({
  taxableAmount: decimalText,
  cgst: decimalText,
  sgst: decimalText,
  igst: decimalText,
  lineTotal: decimalText,
});

export const lineViewSchema = amountsSchema.extend({
  gstNotClaimable: z.boolean(),
  lineNo: z.number(),
  itemId: z.string(),
  itemName: z.string(),
  hsn: z.string().nullable(),
  unitName: z.string(),
  quantity: decimalText,
  rate: decimalText,
  discountPercent: decimalText,
  taxRate: decimalText,
  tracksStock: z.boolean(), // the item's type now; false: "Service - no stock change"
  received: decimalText, // what came; the billed quantity unless it was short
  returned: decimalText, // sent back on active supplier returns
  alreadyCounted: z.boolean(), // old bill: the goods were in the opening stock, so no stock moved
  wholeNumbers: z.boolean(), // the unit now; step the quantity by 1
});

export const totalsSchema = z.object({
  subtotal: decimalText,
  cgst: decimalText,
  sgst: decimalText,
  igst: decimalText,
  roundOff: decimalText, // signed; "0" when none
  total: decimalText,
  gstTotal: decimalText, // cgst + sgst + igst
  inputTaxCredit: decimalText, // GST claimed back: claimable lines of a Regular business, else "0"
  gstAddedToCost: decimalText, // gstTotal - inputTaxCredit
});

const personSchema = z.object({ userId: z.string().nullable(), name: z.string().nullable() });

export const purchaseViewSchema = z.object({
  id: z.string(),
  order: z.object({ id: z.string(), number: z.string() }).nullable(), // the purchase order it was made from
  status: z.enum(["DRAFT", "RECEIVED", "CANCELLED"]),
  number: z.string().nullable(), // null for a draft and a discarded draft
  version: z.number(),
  billNo: z.string(),
  billDate: z.string(), // YYYY-MM-DD
  dueDate: z.string().nullable(),
  dueDay: z.string(), // the day it falls due: the due date, else 30 days after the bill date
  overdue: z.boolean(), // received, money still owed, past the due day (India date)
  supplyType: z.enum(["INTRA", "INTER"]),
  supplyTypeDerived: z.boolean(), // true: the two GSTINs decide it; lock the switch
  note: z.string().nullable(),
  supplier: z.object({
    id: z.string(),
    name: z.string(),
    gstin: z.string().nullable(),
    stateCode: z.string().nullable(),
    stateName: z.string().nullable(),
  }),
  // The company's registration: frozen on the bill once it is received.
  registration: z.enum(REGISTRATIONS).nullable(),
  claimsInputTax: z.boolean(), // true: "Input tax credit"; false: "GST paid, added to cost"
  companyStateCode: z.string().nullable(),
  totals: totalsSchema,
  paid: decimalText, // the active payments on it
  credited: decimalText, // taken off by supplier returns
  due: decimalText, // total less paid and credited
  returns: z.array(z.object({ id: z.string(), number: z.string(), date: z.string(), total: decimalText, short: z.boolean(), cancelled: z.boolean() })),
  payments: z.array(
    z.object({ allocationId: z.string(), paymentId: z.string(), number: z.string(), paidOn: z.string(), mode: z.enum(["CASH", "BANK_TRANSFER", "UPI", "CHEQUE", "OTHER", "SET_OFF"]), amount: decimalText })
  ),
  // What was typed from the supplier's bill (refill the boxes with these); null: worked out.
  billCgst: decimalText.nullable(),
  billSgst: decimalText.nullable(),
  billIgst: decimalText.nullable(),
  lines: z.array(lineViewSchema),
  stock: z.array(
    z.object({
      lineNo: z.number(),
      itemId: z.string(),
      itemName: z.string(),
      kind: z.enum(["RECEIVED", "CANCELLED", "RETURNED", "RETURN_CANCELLED"]),
      quantity: decimalText, // signed
      unit: z.string(),
      unitCost: decimalText.nullable(),
      createdAt: z.string(),
    })
  ),
  history: z.array(
    z.object({
      event: z.enum(["CREATED", "RECEIVED", "CANCELLED", "DISCARDED", "SUPPLIER_RETURN", "RETURN_CANCELLED"]),
      at: z.string(),
      by: personSchema,
      detail: z.string().nullable(), // the number, or the cancel reason
    })
  ),
  cancelReason: z.string().nullable(),
  createdBy: personSchema,
  source: z.enum(["USER", "AGENT"]),
  agentId: z.string().nullable(),
  companyComplete: z.boolean(), // false: receive is refused until Settings > Company is completed
  can: z.object({ edit: z.boolean(), receive: z.boolean(), discard: z.boolean(), cancel: z.boolean(), copy: z.boolean(), pay: z.boolean(), return: z.boolean() }),
});
export type PurchaseView = z.infer<typeof purchaseViewSchema>;

/** What a draft would be worth: the dry run of a save. */
export const draftPreviewSchema = z.object({
  supplyType: z.enum(["INTRA", "INTER"]),
  supplyTypeDerived: z.boolean(),
  registration: z.enum(REGISTRATIONS).nullable(),
  claimsInputTax: z.boolean(),
  lines: z.array(amountsSchema.extend({ lineNo: z.number(), taxRate: decimalText })),
  totals: totalsSchema,
});
export type DraftPreview = z.infer<typeof draftPreviewSchema>;

export const saveResultSchema = z.object({
  purchase: purchaseViewSchema.nullable(), // null for a dry run
  preview: draftPreviewSchema.nullable(), // only for a dry run
  changed: z.boolean(), // false: the same values again, nothing was written
  replayed: z.boolean(), // true: a retry of a create that had already saved
});
export type SaveResult = z.infer<typeof saveResultSchema>;

const stockChangeSchema = z.object({
  lineNo: z.number(),
  itemId: z.string(),
  itemName: z.string(),
  unit: z.string(),
  tracksStock: z.boolean(), // false: "No stock change"
  onHandBefore: decimalText.nullable(),
  onHandAfter: decimalText.nullable(),
});

export const receiveResultSchema = z.object({
  purchase: purchaseViewSchema, // unchanged on a dry run
  lines: z.array(
    stockChangeSchema.extend({
      unitCost: decimalText.nullable(), // stock unit cost, 4 decimals; null for a service
      costPriceBefore: decimalText, // the item's cost price now
      costPriceAfter: decimalText, // ... and once this bill is received
      openingDate: z.string().nullable(), // set: the bill is dated on or before this opening stock date, so ask `alreadyCounted` for this line
      alreadyCounted: z.boolean(), // the answer: no stock moves and the cost price stays
    })
  ),
  // Set when less came than billed. id and number are null on a dry run.
  shortReturn: z.object({ id: z.string().nullable(), number: z.string().nullable(), total: decimalText, youWillOwe: decimalText }).nullable(),
  replayed: z.boolean(),
});
export type ReceiveResult = z.infer<typeof receiveResultSchema>;

export const cancelResultSchema = z.object({
  purchase: purchaseViewSchema,
  lines: z.array(stockChangeSchema),
  replayed: z.boolean(),
  warning: z.string().nullable(), // the bill's GST month is closed: cancel is still allowed
});
export type CancelResult = z.infer<typeof cancelResultSchema>;

export const purchaseRowSchema = z.object({
  id: z.string(),
  status: z.enum(["DRAFT", "RECEIVED", "CANCELLED"]),
  number: z.string().nullable(),
  supplierId: z.string(),
  supplierName: z.string(),
  billNo: z.string(),
  billDate: z.string(),
  dueDate: z.string().nullable(),
  total: decimalText,
});
export const purchaseListSchema = z.object({
  rows: z.array(purchaseRowSchema),
  total: z.number(),
  page: z.number(),
  pageCount: z.number(),
  can: z.object({ cancel: z.boolean() }), // owner or admin: show "Cancel bill" on received rows
  oldBalances: z.number(), // with a due filter: old balances also due, not listed here (0 otherwise)
});
export type PurchaseList = z.infer<typeof purchaseListSchema>;

export const supplierSummarySchema = z.object({
  billsReceived: z.number(),
  valueReceived: decimalText, // their totals, GST and round-off included; "0" when none
  lastBillDate: z.string().nullable(), // newest bill date among received bills
  draftCount: z.number(),
});
export type SupplierSummary = z.infer<typeof supplierSummarySchema>;

export const supplierOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
  gstin: z.string().nullable(),
  stateCode: z.string().nullable(),
  stateName: z.string().nullable(),
});
export const itemOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
  sku: z.string(),
  unit: z.string(),
  wholeNumbers: z.boolean(),
  taxRate: decimalText, // the line's GST % starts here
  costPrice: decimalText,
  tracksStock: z.boolean(),
});
export type SupplierOption = z.infer<typeof supplierOptionSchema>;
export type ItemOption = z.infer<typeof itemOptionSchema>;

// ---------- Pure helpers ----------

export type PricedLine = LineAmounts & { taxRate: Decimal; gstNotClaimable: boolean };

export const BILL_TAX_FIELD = { cgst: "billCgst", sgst: "billSgst", igst: "billIgst" } as const;
type TaxName = keyof typeof BILL_TAX_FIELD;
export type EnteredTax = Partial<Record<TaxName, Decimal | null>>;
type Mismatch = { mismatch: { computed: Decimal; printed: Decimal; tax?: TaxName } };

export type PricedBill = {
  lines: PricedLine[];
  subtotal: Decimal;
  cgst: Decimal;
  sgst: Decimal;
  igst: Decimal;
  computed: Decimal; // sum of the line totals
  roundOff: Decimal;
  total: Decimal;
};

/**
 * Works out every line and the bill: lines first (plan section 4), then the
 * totals as sums of the lines. `printed` is the total on the supplier's bill:
 * the round-off is printed minus computed, or null when they are more than
 * ₹1 apart. Without it the round-off is 0. `entered` is the GST printed on the
 * bill: within ₹1 it replaces the worked-out figure, the difference going on
 * the line with the most of that tax; further apart is a mismatch naming `tax`.
 */
export function priceBill(
  lines: { quantity: Decimal; rate: Decimal; discountPercent: Decimal; taxRate: Decimal; gstNotClaimable?: boolean }[],
  supply: "INTRA" | "INTER",
  printed: Decimal | null,
  entered: EnteredTax = {}
): PricedBill | Mismatch {
  const priced = lines.map((l) => ({ ...lineAmounts({ ...l, supply }), taxRate: l.taxRate, gstNotClaimable: !!l.gstNotClaimable }));
  const sum = (pick: (l: PricedLine) => Decimal) => priced.reduce((s, l) => s.plus(pick(l)), new Decimal(0));
  for (const tax of ["cgst", "sgst", "igst"] as const) {
    const want = entered[tax];
    if (!want) continue;
    const worked = sum((l) => l[tax]);
    let diff = roundOffFor(want, worked);
    if (!diff || (worked.isZero() && !want.isZero())) return { mismatch: { computed: worked, printed: want, tax } };
    // Biggest first; a reduction larger than one line's tax carries on, so no line goes below 0.
    for (const l of [...priced].sort((a, b) => b[tax].cmp(a[tax]))) {
      const add = Decimal.max(diff, l[tax].neg());
      l[tax] = l[tax].plus(add);
      l.total = l.total.plus(add);
      diff = diff.minus(add);
      if (diff.isZero()) break;
    }
  }
  const computed = sum((l) => l.total);
  const roundOff = printed ? roundOffFor(printed, computed) : new Decimal(0);
  if (!roundOff) return { mismatch: { computed, printed: printed as Decimal } };
  return {
    lines: priced,
    subtotal: sum((l) => l.taxable),
    cgst: sum((l) => l.cgst),
    sgst: sum((l) => l.sgst),
    igst: sum((l) => l.igst),
    computed,
    roundOff,
    total: computed.plus(roundOff),
  };
}

export const isMismatch = (b: PricedBill | Mismatch): b is Mismatch => "mismatch" in b;
