import { Prisma } from "@prisma/client";
import { z } from "zod";
import { PLAIN_DECIMAL } from "@/backend/lib/numbers";
import { Refusal, type ServiceResult } from "@/backend/lib/result";

// The stock module's contract: every input and output, the error codes and the
// idempotency keys. Screens and the future Moppo agent use exactly these shapes.

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

// ---------- Errors ----------

export const STOCK_ERROR_CODES = [
  "INVALID_INPUT",
  "NOT_FOUND",
  "ITEM_ARCHIVED",
  "NOT_TRACKED",
  "WHOLE_NUMBER_REQUIRED",
  "INSUFFICIENT_STOCK",
  "OPENING_EXISTS",
  "NOT_REVERSIBLE",
  "STOCK_CHANGED",
  "ALREADY_REVERSED",
  "KEY_REUSED",
  "NO_LOCATION",
  "RETRY",
  "FORBIDDEN",
] as const;

export const stockErrorSchema = z.object({
  code: z.enum(STOCK_ERROR_CODES),
  message: z.string(), // one plain sentence: what is wrong and what to do
  field: z.string().optional(), // input path; on opening stock, the row index
  details: z.record(z.string(), z.string()).optional(),
});
export type StockError = z.infer<typeof stockErrorSchema>;
export type StockResult<T> = ServiceResult<T, StockError>;

/** Thrown inside a stock transaction to roll it back; the service returns its error. */
export class StockRefusal extends Refusal<StockError> {
  /** index: which line of a multi-line posting was refused. */
  constructor(error: StockError, readonly index = 0) {
    super(error);
  }
}

const qty = (d: Decimal) => d.toString();

export const refuse = {
  invalid: (message: string, field?: string): StockError => ({ code: "INVALID_INPUT", message, field }),
  itemNotFound: (): StockError => ({ code: "NOT_FOUND", message: "This item doesn't exist. Pick an item from the list." }),
  lineNotFound: (): StockError => ({ code: "NOT_FOUND", message: "This stock line doesn't exist. Reload the ledger and try again." }),
  archived: (item: string): StockError => ({
    code: "ITEM_ARCHIVED",
    message: `${item} is archived. Restore it before changing its stock.`,
  }),
  notTracked: (item: string): StockError => ({
    code: "NOT_TRACKED",
    message: `${item}'s item type doesn't track stock. Turn on stock tracking for that type first.`,
  }),
  wholeNumber: (unit: string): StockError => ({
    code: "WHOLE_NUMBER_REQUIRED",
    message: `${unit} takes whole numbers only. Enter the quantity without decimals.`,
  }),
  insufficient: (item: string, onHand: Decimal, unit: string, requested: Decimal): StockError => ({
    code: "INSUFFICIENT_STOCK",
    message: onHand.gt(0)
      ? `Only ${qty(onHand)} ${unit} in stock. Remove ${qty(onHand)} or fewer.`
      : `${item} is out of stock.`,
    details: { onHand: qty(onHand), unit, requested: qty(requested) },
  }),
  tooLarge: (unit: string): StockError => ({
    code: "INVALID_INPUT",
    message: `Quantity is too large. On hand can't go above ${qty(MAX_QUANTITY)} ${unit}.`,
    field: "quantity",
  }),
  openingExists: (item: string): StockError => ({
    code: "OPENING_EXISTS",
    message: `${item} already has opening stock. Reverse it or adjust stock instead.`,
  }),
  notReversible: (): StockError => ({
    code: "NOT_REVERSIBLE",
    message: "Only opening stock, adjustments and stock counts can be reversed. Correct other lines through their document.",
  }),
  changedSinceSeen: (seen: Decimal, now: Decimal): StockError => ({
    code: "STOCK_CHANGED",
    message: `Stock went from ${qty(seen)} to ${qty(now)} after you typed this. Count again, or save to keep your number.`,
  }),
  alreadyReversed: (): StockError => ({
    code: "ALREADY_REVERSED",
    message: "This line has already been reversed. Adjust stock if it still needs a change.",
  }),
  keyReused: (): StockError => ({
    code: "KEY_REUSED",
    message: "This request was already used for a different change. Start a new change and try again.",
  }),
  noLocation: (): StockError => ({
    code: "NO_LOCATION",
    message: "This company has no active store to hold stock. Ask support to restore the main store.",
  }),
  forbidden: (message: string): StockError => ({ code: "FORBIDDEN", message }),
  retry: (): StockError => ({
    code: "RETRY",
    message: "The connection dropped before the change was saved. Try again; nothing is saved twice.",
  }),
  busy: (): StockError => ({
    code: "RETRY",
    message: "Stock was busy with other changes, so this one wasn't saved. Try again; nothing is saved twice.",
  }),
};

// ---------- Quantities, costs, notes ----------

export const MAX_QUANTITY = new Decimal("99999999999.999"); // Decimal(14,3)
const MAX_COST = new Decimal("9999999999.99"); // fits Decimal(14,4); screens use 2

const decimals = (v: string) => (v.split(".")[1] ?? "").length;

/** Why a quantity text is refused, or null. The sign comes from the action, not the text. */
export function quantityProblem(v: string): string | null {
  if (!PLAIN_DECIMAL.test(v)) return "Enter the quantity as a plain number, like 5 or 2.5.";
  if (v.startsWith("-")) return "Enter the quantity without a sign; choose Add or Remove instead.";
  if (decimals(v) > 3) return "Quantity can have at most 3 decimals.";
  const d = new Decimal(v);
  if (d.isZero()) return "Enter a quantity above 0.";
  if (d.gt(MAX_QUANTITY)) return "Quantity is too large.";
  return null;
}

export const quantitySchema = z
  .string({ message: "Enter a quantity." })
  .trim()
  .superRefine((v, c) => {
    const problem = quantityProblem(v);
    if (problem) c.addIssue({ code: "custom", message: problem });
  });

export const unitCostSchema = z
  .string()
  .trim()
  .superRefine((v, c) => {
    if (!PLAIN_DECIMAL.test(v)) c.addIssue({ code: "custom", message: "Enter the cost as a plain number, like 12.50." });
    else if (v.startsWith("-")) c.addIssue({ code: "custom", message: "Cost cannot be negative." });
    else if (decimals(v) > 2) c.addIssue({ code: "custom", message: "Cost can have at most 2 decimals." });
    else if (new Decimal(v).gt(MAX_COST)) c.addIssue({ code: "custom", message: "Cost is too large." });
  });

/** Signed quantity for a line: in is positive, out is negative. */
export const signed = (direction: "IN" | "OUT", quantity: string) =>
  direction === "IN" ? new Decimal(quantity) : new Decimal(quantity).neg();

// ---------- Idempotency keys (ARCHITECTURE §6: refType:refId:lineIndex) ----------

export const REF = { OPENING: "OPENING", ADJUST: "ADJUST", REVERSAL: "REVERSAL", PRODUCTION: "PRODUCTION", PRODUCTION_CANCEL: "PRODUCTION_CANCEL", COUNT: "COUNT" } as const;
export const REVERSIBLE_REFS: readonly string[] = [REF.OPENING, REF.ADJUST, REF.COUNT];

export const keys = {
  opening: (itemId: string) => `${REF.OPENING}:${itemId}:0`,
  adjust: (requestId: string) => `${REF.ADJUST}:${requestId}:0`,
  count: (requestId: string, itemId: string) => `${REF.COUNT}:${requestId}:${itemId}`,
  reversal: (movementId: string) => `${REF.REVERSAL}:${movementId}:0`,
};

// ---------- Write inputs ----------

const itemId = z.string({ message: "Choose an item." }).trim().min(1, "Choose an item.").max(40);
const dryRun = z.boolean().default(false);

export const adjustInput = z
  .object({
    itemId,
    direction: z.enum(["IN", "OUT"], { message: "Choose Add or Remove." }),
    quantity: quantitySchema,
    note: z.string().trim().max(200, "Keep the note to 200 characters.").default(""),
    // Made once per intended change (when the dialog opens); a retry sends the same one.
    requestId: z.uuid({ message: "requestId must be a UUID made once per change." }),
    dryRun,
  })
  // A preview may come before the note is typed; a real write needs one.
  .superRefine((v, c) => {
    if (!v.dryRun && v.note.length < 3) {
      c.addIssue({ code: "custom", path: ["note"], message: "Enter a note of at least 3 characters saying why the stock changed." });
    }
  });
export type AdjustInput = z.input<typeof adjustInput>;

export const openingRowInput = z.object({
  itemId,
  quantity: quantitySchema,
  unitCost: unitCostSchema.optional(), // defaults to the item's cost price
  note: z.string().trim().max(200, "Keep the note to 200 characters.").optional(), // defaults to "Opening stock"
});

export const OPENING_MAX_ROWS = 25;

export const openingInput = z.object({
  rows: z
    .array(openingRowInput)
    .min(1, "Enter a quantity for at least one item.")
    .max(OPENING_MAX_ROWS, `Save at most ${OPENING_MAX_ROWS} rows at a time.`)
    .superRefine((rows, c) => {
      const seen = new Set<string>();
      rows.forEach((r, i) => {
        if (seen.has(r.itemId)) c.addIssue({ code: "custom", message: "This item is already in another row.", path: [i, "itemId"] });
        seen.add(r.itemId);
      });
    }),
  dryRun,
});
export type OpeningInput = z.input<typeof openingInput>;

export const COUNT_MAX_ROWS = 100;

const shelf = z
  .string({ message: "Type a number, 0 or more." })
  .trim()
  .refine((v) => PLAIN_DECIMAL.test(v) && !v.startsWith("-") && decimals(v) <= 3 && new Decimal(v).lte(MAX_QUANTITY), "Type a number, 0 or more.");

// `seen` is the on-hand figure the person was shown: the row is refused if stock moved since.
export const countInput = z.object({
  rows: z
    .array(z.object({ itemId, counted: shelf, seen: shelf }))
    .min(1, "Type a count for at least one item.")
    .max(COUNT_MAX_ROWS, `Save up to ${COUNT_MAX_ROWS} items at a time.`)
    .superRefine((rows, c) => {
      const seen = new Set<string>();
      rows.forEach((r, i) => {
        if (seen.has(r.itemId)) c.addIssue({ code: "custom", message: "This item is already in another row.", path: [i, "itemId"] });
        seen.add(r.itemId);
      });
    }),
  note: z.string().trim().max(200, "Keep the note to 200 characters.").default(""),
  requestId: z.uuid({ message: "requestId must be a UUID made once per count." }),
});
export type CountInput = z.input<typeof countInput>;
export type CountResult = { changed: number; matched: number; replayed: boolean };

export const reverseInput = z.object({
  movementId: z.string({ message: "Choose a stock line." }).trim().min(1, "Choose a stock line.").max(40),
  dryRun,
});
export type ReverseInput = z.input<typeof reverseInput>;

// ---------- Read inputs (lenient: a mistyped URL shows the normal list) ----------

export const STOCK_PAGE_SIZE = 25;

export const listStockInput = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  kindId: z.string().trim().max(40).optional().catch(undefined),
  stock: z.enum(["all", "low", "out"]).default("all").catch("all"),
  sort: z.enum(["name_asc", "name_desc", "newest", "oldest", "onhand_asc"]).default("name_asc").catch("name_asc"),
  status: z.enum(["active", "archived", "all"]).default("active").catch("active"),
  // Opening stock screen: only items that have no opening line yet.
  openingMissing: z.boolean().default(false).catch(false),
  page: z.coerce.number().int().min(1).default(1).catch(1),
});
export type ListStockInput = z.input<typeof listStockInput>;

// Keyset cursor: "<createdAt ISO>_<line id>" of a line on the current page.
const cursorSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z_[\w-]{1,40}$/, "This page link is out of date. Open the ledger again.");

export const ledgerInput = z.object({
  itemId,
  cursor: cursorSchema.optional(),
  direction: z.enum(["older", "newer"]).default("older"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type LedgerInput = z.input<typeof ledgerInput>;

export const encodeCursor = (line: { createdAt: Date; id: string }) => `${line.createdAt.toISOString()}_${line.id}`;
export function decodeCursor(cursor: string) {
  const at = cursor.indexOf("Z_");
  return { createdAt: new Date(cursor.slice(0, at + 1)), id: cursor.slice(at + 2) };
}

// ---------- Outputs (Decimals as strings, dates as ISO strings) ----------

const decimalText = z.string();

export const linePreviewSchema = z.object({
  id: z.string().nullable(), // null in a dry run
  itemId: z.string(),
  quantity: decimalText, // signed
  refType: z.string(),
  refId: z.string().nullable(),
  note: z.string().nullable(),
  unitCost: decimalText.nullable(),
  source: z.enum(["USER", "AGENT"]),
  agentId: z.string().nullable(),
  createdAt: z.string().nullable(), // null in a dry run
});

export type LinePreview = z.infer<typeof linePreviewSchema>;

export const writeResultSchema = z.object({
  onHandBefore: decimalText,
  onHandAfter: decimalText,
  unit: z.string(),
  line: linePreviewSchema,
  replayed: z.boolean(), // true when the key already existed with the same change
});
export type WriteResult = z.infer<typeof writeResultSchema>;

export const openingResultSchema = z.object({ rows: z.array(writeResultSchema) });
export type OpeningResult = z.infer<typeof openingResultSchema>;

export const stockRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  sku: z.string(),
  kind: z.object({ id: z.string(), name: z.string() }),
  unit: z.string(),
  wholeNumbers: z.boolean(),
  onHand: decimalText,
  reorderLevel: decimalText,
  costPrice: decimalText.nullable(), // null: the person may not see costs
  lastMovementAt: z.string().nullable(),
  hasOpening: z.boolean(),
  isActive: z.boolean(),
});
/** What this person may do on the stock screens (owner, until T12). Hide the buttons they can't use. */
export const stockCanSchema = z.object({ opening: z.boolean(), reverse: z.boolean() });
export type StockCan = z.infer<typeof stockCanSchema>;

export const stockListSchema = z.object({
  can: stockCanSchema,
  rows: z.array(stockRowSchema),
  total: z.number(),
  page: z.number(),
  pageCount: z.number(),
});
export type StockList = z.infer<typeof stockListSchema>;

export const ENTRIES = ["OPENING", "ADDED", "REMOVED", "REVERSAL", "COUNT"] as const;

export const ledgerLineSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  entry: z.enum(ENTRIES),
  type: z.string(), // MovementType; T07+ lines carry PURCHASE_IN, SALE_OUT, ...
  refType: z.string().nullable(),
  refId: z.string().nullable(),
  productionNumber: z.string().nullable(), // PRD/2026-27/0001 for lines that came from or were taken back from a production order (refId is the order's id)
  purchaseNumber: z.string().nullable(), // PUR/2026-27/0001 for lines that came from or were taken back from a purchase bill (refId is the bill's id)
  noteNumber: z.string().nullable(), // CN/2026-27/0001 for goods returned on a credit note (refId is the note's id)
  saleNumber: z.string().nullable(), // INV/2026-27/0001 for lines that went out on or came back from an invoice (refId is the invoice's id)
  quantity: decimalText, // signed
  balance: decimalText, // on hand right after this line
  unitCost: decimalText.nullable(),
  note: z.string().nullable(),
  by: z.object({ userId: z.string().nullable(), name: z.string().nullable() }),
  source: z.enum(["USER", "AGENT"]),
  agentId: z.string().nullable(),
  reversible: z.boolean(),
  reversedBy: z.string().nullable(), // id of the line that reversed this one
});
export const ledgerSchema = z.object({
  item: z.object({
    id: z.string(),
    name: z.string(),
    sku: z.string(),
    unit: z.string(),
    wholeNumbers: z.boolean(),
    reorderLevel: decimalText,
    isActive: z.boolean(),
    tracksStock: z.boolean(), // false: the item's type doesn't track stock; hide Adjust and Opening
  }),
  onHand: decimalText,
  hasOpening: z.boolean(),
  can: stockCanSchema,
  lines: z.array(ledgerLineSchema), // newest first
  newerCursor: z.string().nullable(), // pass with direction "newer"; null on the newest page
  olderCursor: z.string().nullable(), // pass with direction "older"; null on the oldest page
});
export type Ledger = z.infer<typeof ledgerSchema>;

export const onHandSchema = z.record(z.string(), decimalText); // itemId -> on hand
export type OnHand = z.infer<typeof onHandSchema>;

// ---------- Pure helpers ----------

/** What a line means to a person: opening, added, removed or a reversal. */
export function entryOf(line: { refType: string | null; quantity: Decimal }): (typeof ENTRIES)[number] {
  if (line.refType === REF.OPENING) return "OPENING";
  if (line.refType === REF.REVERSAL) return "REVERSAL";
  if (line.refType === REF.COUNT) return "COUNT";
  return line.quantity.isNegative() ? "REMOVED" : "ADDED";
}

/**
 * Balance after each line, newest first: the newest line's balance is `top`,
 * and each older one is the line above it minus that line's quantity.
 */
export function runningBalances(top: Decimal, quantities: Decimal[]): Decimal[] {
  const out: Decimal[] = [];
  let balance = top;
  for (const q of quantities) {
    out.push(balance);
    balance = balance.minus(q);
  }
  return out;
}

export { invalidFrom } from "@/backend/lib/result";
