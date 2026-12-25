import { Prisma } from "@prisma/client";
import { z } from "zod";
import { isoDate } from "@/backend/lib/date";
import { Refusal, type ServiceResult } from "@/backend/lib/result";
import { quantityProblem, quantitySchema, MAX_QUANTITY, REF } from "@/backend/modules/stock/schema";

// The production module's contract (T08 plan): every input, output, error code and
// idempotency key. Screens and the future Moppo agent use exactly these shapes.

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

// ---------- Errors ----------

export const PRODUCTION_ERROR_CODES = [
  "INVALID_INPUT",
  "NOT_FOUND",
  "FORBIDDEN",
  "RETRY",
  "STALE",
  "KEY_REUSED",
  "ITEM_NOT_FOUND",
  "ITEM_ARCHIVED",
  "NOT_TRACKED",
  "NOT_PRODUCIBLE",
  "WHOLE_NUMBER_REQUIRED",
  "RECIPE_CYCLE",
  "RECIPE_SELF_INPUT",
  "RECIPE_EXISTS",
  "RECIPE_INACTIVE",
  "NO_ACTIVE_RECIPE",
  "ORDER_NOT_DRAFT",
  "ORDER_NOT_COMPLETED",
  "ORDER_NOT_PART_DONE",
  "NOT_LAST_RUN",
  "TOO_MANY_PIECES",
  "INSUFFICIENT_STOCK",
  "OUTPUT_IN_USE",
  "NO_LOCATION",
] as const;

export type ProductionError = {
  code: (typeof PRODUCTION_ERROR_CODES)[number];
  message: string; // one plain sentence: what is wrong and what to do
  field?: string; // input path, e.g. "lines.2.quantity"
  details?: Record<string, string>; // INSUFFICIENT_STOCK: lines.<n>.quantity -> "Short of Steel: ..."
};
export type ProductionResult<T> = ServiceResult<T, ProductionError>;

/** Thrown inside a production transaction to roll it back; the service returns its error. */
export class ProductionRefusal extends Refusal<ProductionError> {}

export const MAX_LINES = 100;
export const PRODUCTION_PAGE_SIZE = 25;

/** The first Zod issue as INVALID_INPUT with its field path. */
export function invalidFrom(issues: readonly { message: string; path: readonly PropertyKey[] }[]): ProductionError {
  const [first] = issues;
  return refuse.invalid(first.message, first.path.length ? first.path.map(String).join(".") : undefined);
}

/** "Pieces can't be fractions." in the unit's plural. */
export const wholeNumberMessage = (unit: string) =>
  `${/s$/i.test(unit) ? unit : /(x|z|ch|sh)$/i.test(unit) ? `${unit}es` : `${unit}s`} can't be fractions. Enter a whole number.`;

export const refuse = {
  invalid: (message: string, field?: string): ProductionError => ({ code: "INVALID_INPUT", message, field }),
  recipeNotFound: (): ProductionError => ({ code: "NOT_FOUND", message: "This recipe doesn't exist. Reload the list and try again." }),
  orderNotFound: (): ProductionError => ({ code: "NOT_FOUND", message: "This production order doesn't exist. Reload the list and try again." }),
  itemNotFound: (field: string): ProductionError => ({ code: "ITEM_NOT_FOUND", message: "Choose an item from the list.", field }),
  archived: (name: string, field?: string): ProductionError => ({ code: "ITEM_ARCHIVED", message: `${name} is archived. Restore it or choose another item.`, field }),
  notTracked: (name: string, field?: string): ProductionError => ({ code: "NOT_TRACKED", message: `${name} doesn't track stock, so it can't be used in production.`, field }),
  notProducible: (name: string): ProductionError => ({
    code: "NOT_PRODUCIBLE",
    message: `${name}'s item type can't be made in production. Turn on "Can be made in production" for that type in Item types and units.`,
    field: "outputItemId",
  }),
  notComponent: (name: string, field: string): ProductionError => ({
    code: "INVALID_INPUT",
    message: `${name}'s item type can't be used as a part. Change it in Item types and units.`,
    field,
  }),
  whole: (unit: string, name: string, field?: string): ProductionError => ({
    code: "WHOLE_NUMBER_REQUIRED",
    message: `${name}: ${wholeNumberMessage(unit)}`,
    field,
  }),
  stale: (what: string): ProductionError => ({
    code: "STALE",
    message: `Someone else saved changes to this ${what} while you were editing. Reload to see them.`,
  }),
  selfInput: (name: string, field: string): ProductionError => ({
    code: "RECIPE_SELF_INPUT",
    message: `${name} can't be a part of its own recipe.`,
    field,
  }),
  cycle: (output: string, closing: string, field: string): ProductionError => ({
    code: "RECIPE_CYCLE",
    message: `${output} needs ${closing}, which already needs ${output} in its recipe. Remove one of these parts.`,
    field,
  }),
  recipeExists: (name: string, recipeId: string): ProductionError => ({
    code: "RECIPE_EXISTS",
    message: `${name} already has an active recipe. Archive that one first, or edit it.`,
    field: "outputItemId",
    details: { recipeId },
  }),
  recipeInactive: (name: string): ProductionError => ({
    code: "RECIPE_INACTIVE",
    message: `The recipe for ${name} is archived. Restore it, or refresh this order from the current recipe.`,
  }),
  noRecipe: (name: string): ProductionError => ({
    code: "NO_ACTIVE_RECIPE",
    message: `${name} has no active recipe. Create one first.`,
    field: "outputItemId",
  }),
  keyReused: (): ProductionError => ({ code: "KEY_REUSED", message: "This request was already used for a different order. Reload the page and try again." }),
  notDraft: (): ProductionError => ({ code: "ORDER_NOT_DRAFT", message: "This order is no longer a draft." }),
  notCompleted: (): ProductionError => ({ code: "ORDER_NOT_COMPLETED", message: "Only an order with something made can be cancelled. Discard a draft instead." }),
  notPartDone: (): ProductionError => ({ code: "ORDER_NOT_PART_DONE", message: "Only an order that is part done can be closed." }),
  notLastRun: (): ProductionError => ({ code: "NOT_LAST_RUN", message: "Cancel the last run first." }),
  runNotFound: (): ProductionError => ({ code: "NOT_FOUND", message: "This run doesn't exist. Reload the page and try again." }),
  tooManyPieces: (left: string): ProductionError => ({ code: "TOO_MANY_PIECES", message: `Only ${left} left to make.`, field: "good" }),
  futureDate: (): ProductionError => ({ code: "INVALID_INPUT", message: "The date can't be in the future.", field: "date" }),
  tooMany: (): ProductionError => ({ code: "INVALID_INPUT", message: `A recipe can have up to ${MAX_LINES} parts.`, field: "lines" }),
  noLines: (): ProductionError => ({ code: "INVALID_INPUT", message: "Add at least one part.", field: "lines" }),
  duplicate: (name: string, field: string): ProductionError => ({ code: "INVALID_INPUT", message: `${name} is listed twice. Merge the two lines into one.`, field }),
  tooSmall: (name: string, field?: string): ProductionError => ({
    code: "INVALID_INPUT",
    message: `The quantity of ${name} for this order rounds to 0. Make a larger quantity.`,
    field,
  }),
  tooLarge: (name: string, field?: string): ProductionError => ({
    code: "INVALID_INPUT",
    message: `The quantity of ${name} for this order is too large.`,
    field,
  }),
  outputInUse: (name: string, onHand: string, made: string, unit: string, by: "order" | "run"): ProductionError => ({
    code: "OUTPUT_IN_USE",
    message: `Can't cancel: only ${onHand} of the ${made} ${unit} of ${name} made ${by === "run" ? "in this run" : "by this order"} are still in stock.`,
    details: { onHand, made, unit },
  }),
  retry: (): ProductionError => ({
    code: "RETRY",
    message: "The connection dropped before the change was saved. Try again; nothing is saved twice.",
  }),
  busy: (): ProductionError => ({
    code: "RETRY",
    message: "The system was busy, so this change wasn't saved. Try again; nothing is saved twice.",
  }),
};

// ---------- Idempotency keys ----------

export { REF };

export const keys = {
  newRecipe: (requestId: string) => `RECIPE_NEW:${requestId}`,
  newOrder: (requestId: string) => `PRODUCTION_NEW:${requestId}`,
  // Run 1 keeps the key orders had before there were runs; later runs add their number.
  stock: (orderId: string, lineNo: number, runNo = 1) => `${REF.PRODUCTION}:${orderId}:${lineNo}${runNo > 1 ? `:${runNo}` : ""}`,
  stockBack: (orderId: string, lineNo: number, runNo = 1) => `${REF.PRODUCTION_CANCEL}:${orderId}:${lineNo}${runNo > 1 ? `:${runNo}` : ""}`,
  run: (requestId: string) => `PRODUCTION_RUN:${requestId}`,
};

// ---------- Pure rules ----------

/**
 * The quantity of one ingredient for an order: the recipe's quantity x the order
 * quantity / the recipe's output quantity, exact, then rounded half-up to 3 decimals.
 * Always worked from the stored recipe quantities, never from an earlier result.
 */
export const scaleQuantity = (recipeQuantity: Decimal, orderQuantity: Decimal, recipeOutputQuantity: Decimal): Decimal =>
  recipeQuantity.mul(orderQuantity).div(recipeOutputQuantity).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

export const MAX_SCALED = MAX_QUANTITY;

/**
 * The ingredient that would close a loop: `graph` maps each made item to its
 * ingredients (every other active recipe); returns the first of `components`
 * from which `output` can be reached, or null. Walks iteratively with a
 * visited set, so a long chain or an existing loop in the data can't hang it.
 */
export function findLoop(output: string, components: string[], graph: Map<string, string[]>): string | null {
  for (const start of components) {
    const seen = new Set<string>();
    const stack = [start];
    while (stack.length) {
      const at = stack.pop() as string;
      if (at === output) return start;
      if (seen.has(at)) continue;
      seen.add(at);
      stack.push(...(graph.get(at) ?? []));
    }
  }
  return null;
}

// ---------- Write inputs ----------

const id = (message: string) => z.string({ message }).trim().min(1, message).max(40, message);
const requestId = (what: string) => z.uuid({ message: `requestId must be a UUID made once per ${what}.` });
const dryRun = z.boolean().default(false);
const version = z.number({ message: "Send the version you loaded." }).int().min(1);
const notes = z.string().trim().max(500, "Keep the notes to 500 characters.").default("");

const recipeLine = z.object({ itemId: id("Choose a part, or remove the line."), quantity: quantitySchema });
const recipeLines = z.array(recipeLine, { message: "Add at least one part." });

export const createRecipeInput = z.object({
  requestId: requestId("new recipe"),
  outputItemId: id("Choose the item this recipe makes."),
  outputQuantity: quantitySchema, // how much the ingredients below make
  notes,
  lines: recipeLines,
});
export type CreateRecipeInput = z.input<typeof createRecipeInput>;

export const updateRecipeInput = z.object({
  id: id("Choose a recipe."),
  version,
  outputQuantity: quantitySchema,
  notes,
  lines: recipeLines,
});
export type UpdateRecipeInput = z.input<typeof updateRecipeInput>;

export const setRecipeActiveInput = z.object({ id: id("Choose a recipe."), isActive: z.boolean() });
export type SetRecipeActiveInput = z.input<typeof setRecipeActiveInput>;

export const createOrderInput = z.object({
  requestId: requestId("new order"),
  outputItemId: id("Choose what to make."),
  quantity: quantitySchema,
  dryRun,
});
export type CreateOrderInput = z.input<typeof createOrderInput>;

export const orderQuantityInput = z.object({ id: id("Choose an order."), version, quantity: quantitySchema });
export type OrderQuantityInput = z.input<typeof orderQuantityInput>;

export const orderRefInput = z.object({ id: id("Choose an order."), version });
export type OrderRefInput = z.input<typeof orderRefInput>;

export const completeInput = z.object({ id: id("Choose an order."), version, dryRun });
export type CompleteInput = z.input<typeof completeInput>;

// Good or rejected pieces of one run: 0 or blank is allowed for one of the two.
const pieces = z.string({ message: "Enter a quantity." }).trim().default("0").transform((v) => v || "0").superRefine((v, c) => {
  const problem = /^0+(\.0{1,3})?$/.test(v) ? null : quantityProblem(v);
  if (problem) c.addIssue({ code: "custom", message: problem });
});

export const finishRunInput = z
  .object({
    id: id("Choose an order."),
    version,
    requestId: requestId("run"),
    good: pieces,
    rejected: pieces,
    date: z.string().refine(isoDate, "Enter a date.").optional(), // today (India) when left out
    note: notes,
    dryRun,
  })
  .refine((v) => Number(v.good) + Number(v.rejected) > 0, { path: ["good"], message: "Enter good or rejected pieces." });
export type FinishRunInput = z.input<typeof finishRunInput>;

export const closeOrderInput = z.object({
  id: id("Choose an order."),
  version,
  reason: z.string({ message: "Give a reason." }).trim().min(3, "Give a reason of at least 3 characters.").max(200, "Keep the reason to 200 characters."),
});
export type CloseOrderInput = z.input<typeof closeOrderInput>;

export const cancelInput = z.object({
  id: id("Choose an order."),
  version,
  reason: z.string({ message: "Give a reason." }).trim().min(3, "Give a reason of at least 3 characters.").max(200, "Keep the reason to 200 characters."),
  dryRun,
});
export type CancelInput = z.input<typeof cancelInput>;

export const cancelRunInput = cancelInput.extend({ runNo: z.number().int().min(1) });
export type CancelRunInput = z.input<typeof cancelRunInput>;

export const idInput = z.object({ id: id("Choose a record.") });

// ---------- Read inputs (lenient: a mistyped URL shows the normal list) ----------

export const listRecipesInput = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  status: z.enum(["all", "active", "inactive"]).default("all").catch("all"),
  page: z.coerce.number().int().min(1).default(1).catch(1),
});
export type ListRecipesInput = z.input<typeof listRecipesInput>;

export const listOrdersInput = z.object({
  q: z.string().trim().max(100).optional().catch(undefined), // number or output item name
  status: z.enum(["all", "DRAFT", "PART_DONE", "COMPLETED", "CANCELLED", "DISCARDED"]).default("all").catch("all"), // "all" leaves discarded drafts out
  page: z.coerce.number().int().min(1).default(1).catch(1),
});
export type ListOrdersInput = z.input<typeof listOrdersInput>;

export const lookupInput = z.object({
  q: z.string().trim().max(100).default("").catch(""),
  limit: z.coerce.number().int().min(1).max(50).default(20).catch(20),
});
export type LookupInput = z.input<typeof lookupInput>;

// ---------- Outputs ----------

type DecimalText = string; // exact decimal as text, e.g. "2.500"
type Person = { userId: string | null; name: string | null };

export type ItemOption = { id: string; name: string; sku: string | null; unit: string; wholeNumbers: boolean; hasActiveRecipe: boolean };

export type RecipeLineView = {
  lineNo: number;
  itemId: string;
  itemName: string;
  unit: string;
  wholeNumbers: boolean;
  quantity: DecimalText;
  isActive: boolean; // false: the ingredient is archived now
};

export type RecipeView = {
  id: string;
  version: number;
  isActive: boolean;
  outputItem: { id: string; name: string; unit: string; wholeNumbers: boolean; isActive: boolean };
  outputQuantity: DecimalText;
  notes: string | null;
  lines: RecipeLineView[];
  createdBy: Person;
  createdAt: string;
  updatedAt: string;
  can: { edit: boolean; deactivate: boolean; activate: boolean; makeOrder: boolean };
};

export type RecipeSummary = {
  id: string;
  outputItemId: string;
  outputItemName: string;
  unit: string;
  outputQuantity: DecimalText;
  lineCount: number;
  isActive: boolean;
  version: number;
  updatedAt: string;
};
export type RecipeList = { items: RecipeSummary[]; total: number; page: number; pageSize: number };

export type SaveRecipeResult = { recipe: RecipeView; changed: boolean; replayed: boolean };

export type OrderLineView = {
  lineNo: number;
  role: "CONSUME" | "PRODUCE";
  itemId: string;
  itemName: string;
  unitName: string;
  quantity: DecimalText;
  recipeQuantity: DecimalText | null; // CONSUME lines: the recipe's own quantity
  unitCost: DecimalText | null; // null until the first run
  lineCost: DecimalText | null; // parts: what the runs used; output: what the order cost
  used: DecimalText | null; // parts: used by the active runs; output: good pieces made
};

export type OrderView = {
  id: string;
  status: OrderStatus;
  number: string | null; // PRD/2026-27/0001 from the first run; null for a draft and a discarded draft
  version: number;
  recipeId: string;
  recipeVersion: number;
  recipeOutputQuantity: DecimalText;
  recipeChanged: boolean; // the recipe was edited or replaced since this draft was made: offer "Refresh from recipe"
  outputItemId: string;
  outputItemName: string;
  outputUnitName: string;
  quantity: DecimalText;
  componentCost: DecimalText | null;
  estimatedCost: DecimalText | null; // a draft: the parts at today's cost prices; null once completed or cancelled
  costExcludes: string[]; // parts with no cost price: "Cost excludes: X (no cost price)"
  lines: OrderLineView[];
  cancelReason: string | null;
  discarded: boolean; // CANCELLED without ever being completed
  createdBy: Person;
  createdAt: string;
  completedBy: Person | null;
  completedAt: string | null;
  cancelledBy: Person | null;
  cancelledAt: string | null;
  source: "USER" | "AGENT" | "SYSTEM";
  agentId: string | null;
  madeQuantity: DecimalText; // good pieces in active runs
  rejectedQuantity: DecimalText;
  leftQuantity: DecimalText; // still to make; "0" once completed or closed
  runs: RunView[];
  closed: { by: Person; at: string; reason: string } | null;
  itemCost: DecimalText | null; // the made item's cost today
  // complete covers "Finish the rest" and "Finish some". cancel: the only run (cancelOrderAction); cancelRun: the last of several.
  can: { editQuantity: boolean; refresh: boolean; complete: boolean; discard: boolean; cancel: boolean; close: boolean; cancelRun: boolean };
};

export type OrderStatus = "DRAFT" | "PART_DONE" | "COMPLETED" | "CANCELLED";
export type RunView = {
  runNo: number; status: "ACTIVE" | "CANCELLED"; date: string; good: DecimalText; rejected: DecimalText;
  cost: DecimalText | null; costPerPiece: DecimalText | null; note: string | null; by: Person; createdAt: string;
  cancelledBy: Person | null; cancelledAt: string | null; cancelReason: string | null;
};

export type OrderSummary = {
  id: string;
  status: OrderStatus;
  number: string | null;
  madeQuantity: DecimalText;
  rejectedQuantity: DecimalText;
  outputItemName: string;
  recipeName: string; // a recipe is named after the item it makes
  unit: string;
  quantity: DecimalText;
  componentCost: DecimalText | null;
  createdAt: string;
  completedAt: string | null;
};
export type OrderList = { items: OrderSummary[]; total: number; page: number; pageSize: number };

export type DraftLine = { lineNo: number; role: "CONSUME" | "PRODUCE"; itemId: string; itemName: string; unitName: string; quantity: DecimalText; recipeQuantity: DecimalText | null;
  onHand?: DecimalText; shortBy?: DecimalText; // parts, on a createOrder dry run only
};
export type SaveOrderResult = { order: OrderView | null; lines: DraftLine[]; changed: boolean; replayed: boolean };

/** One line of the shortage check, for the preview and the dry run. */
export type StockCheckLine = {
  lineNo: number;
  role: "CONSUME" | "PRODUCE";
  itemId: string;
  itemName: string;
  unit: string;
  needed: DecimalText; // the order's quantity of this line
  onHand: DecimalText; // before
  onHandAfter: DecimalText;
  shortBy: DecimalText; // "0" when enough
};
export type CompletionPreview = { ok: boolean; lines: StockCheckLine[]; shortages: StockCheckLine[]; costExcludes: string[] };

// What a run makes and does to cost. itemCost -> newItemCost: newItemCost is null when the item's cost stays.
export type RunPreview = {
  good: DecimalText; rejected: DecimalText; madeAfter: DecimalText; rejectedAfter: DecimalText;
  costPerPiece: DecimalText | null; itemCost: DecimalText | null; newItemCost: DecimalText | null;
};
export type CompleteResult = { order: OrderView; lines: StockCheckLine[]; costExcludes: string[]; replayed: boolean; run: RunPreview | null };
export type CancelResult = { order: OrderView; lines: StockCheckLine[]; replayed: boolean };
