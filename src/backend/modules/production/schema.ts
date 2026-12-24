import { Prisma } from "@prisma/client";
import { z } from "zod";
import { Refusal, type ServiceResult } from "@/backend/lib/result";
import { quantitySchema, MAX_QUANTITY, REF } from "@/backend/modules/stock/schema";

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
  notCompleted: (): ProductionError => ({ code: "ORDER_NOT_COMPLETED", message: "Only a completed order can be cancelled. Discard a draft instead." }),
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
  outputInUse: (name: string, onHand: string, made: string, unit: string): ProductionError => ({
    code: "OUTPUT_IN_USE",
    message: `Can't cancel: only ${onHand} of the ${made} ${unit} of ${name} made by this order are still in stock.`,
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
  stock: (orderId: string, lineNo: number) => `${REF.PRODUCTION}:${orderId}:${lineNo}`,
  stockBack: (orderId: string, lineNo: number) => `${REF.PRODUCTION_CANCEL}:${orderId}:${lineNo}`,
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

export const cancelInput = z.object({
  id: id("Choose an order."),
  version,
  reason: z.string({ message: "Give a reason." }).trim().min(3, "Give a reason of at least 3 characters.").max(200, "Keep the reason to 200 characters."),
  dryRun,
});
export type CancelInput = z.input<typeof cancelInput>;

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
  status: z.enum(["all", "DRAFT", "COMPLETED", "CANCELLED", "DISCARDED"]).default("all").catch("all"), // "all" leaves discarded drafts out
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
  unitCost: DecimalText | null; // null until completed
  lineCost: DecimalText | null;
};

export type OrderView = {
  id: string;
  status: "DRAFT" | "COMPLETED" | "CANCELLED";
  number: string | null; // PRD/2026-27/0001 once completed; null for a draft and a discarded draft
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
  can: { editQuantity: boolean; refresh: boolean; complete: boolean; discard: boolean; cancel: boolean };
};

export type OrderSummary = {
  id: string;
  status: "DRAFT" | "COMPLETED" | "CANCELLED";
  number: string | null;
  outputItemName: string;
  recipeName: string; // a recipe is named after the item it makes
  unit: string;
  quantity: DecimalText;
  componentCost: DecimalText | null;
  createdAt: string;
  completedAt: string | null;
};
export type OrderList = { items: OrderSummary[]; total: number; page: number; pageSize: number };

export type DraftLine = { lineNo: number; role: "CONSUME" | "PRODUCE"; itemId: string; itemName: string; unitName: string; quantity: DecimalText; recipeQuantity: DecimalText | null };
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

export type CompleteResult = { order: OrderView; lines: StockCheckLine[]; costExcludes: string[]; replayed: boolean };
export type CancelResult = { order: OrderView; lines: StockCheckLine[]; replayed: boolean };
