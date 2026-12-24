import { Prisma, type Role } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import type { db } from "@/backend/database/db";
import { canSeeCosts, isManager, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { containsText } from "@/backend/lib/filters";
import { sameJson } from "@/backend/lib/json";
import { round2, round4 } from "@/backend/lib/money";
import { financialYear, formatNumber, takeNumber } from "@/backend/lib/numbering";
import { runService } from "@/backend/lib/service-run";
import { lockItems, postMovements, type MovementLine, type StockTx } from "@/backend/modules/stock/service";
import { StockRefusal } from "@/backend/modules/stock/schema";
import { lockRecipes } from "./lock";
import {
  cancelInput,
  completeInput,
  createOrderInput,
  createRecipeInput,
  findLoop,
  idInput,
  invalidFrom,
  keys,
  listOrdersInput,
  listRecipesInput,
  lookupInput,
  MAX_LINES,
  MAX_SCALED,
  orderQuantityInput,
  orderRefInput,
  PRODUCTION_ERROR_CODES,
  PRODUCTION_PAGE_SIZE,
  ProductionRefusal,
  REF,
  refuse,
  scaleQuantity,
  setRecipeActiveInput,
  updateRecipeInput,
  type CancelResult,
  type CompleteResult,
  type CompletionPreview,
  type DraftLine,
  type ItemOption,
  type OrderList,
  type OrderView,
  type ProductionError,
  type ProductionResult,
  type RecipeList,
  type RecipeView,
  type SaveOrderResult,
  type SaveRecipeResult,
  type StockCheckLine,
} from "./schema";

// Recipes and production orders (T08). Every function takes ctx and returns { ok, data } or
// { ok: false, error }. Stock moves only through the stock ledger's postMovements.
// Lock order: company recipe lock -> document row (order, recipe) -> units (id order) ->
// items (id order) -> number sequence.

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;
type Db = ReturnType<typeof db>;

const run = <T>(ctx: Ctx, action: Action, work: (ctx: Ctx, client: Db, role: Role) => Promise<T>) =>
  runService<T, ProductionError>(ctx, action, { busy: refuse.busy(), retry: refuse.retry() }, work);

const text = (d: Decimal) => d.toString();
const unique = <T>(xs: T[]) => [...new Set(xs)];
const lockClause = (lock: boolean) => (lock ? Prisma.sql`FOR UPDATE` : Prisma.empty);
const sourceOf = (ctx: Ctx) => ({ source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null });

// ---------- Loading ----------

type ItemRow = {
  id: string; name: string; sku: string | null; isActive: boolean; costPrice: Decimal;
  tracksStock: boolean; canBeInBom: boolean; canBeProduced: boolean; unitName: string; wholeNumbers: boolean;
};

/** Items by id, this company's only (a foreign id is simply missing). costPrice falls back to the cost entered with opening stock when the item has none. */
async function loadItems(tx: StockTx, companyId: string, ids: string[]): Promise<Map<string, ItemRow>> {
  const rows = await tx.$queryRaw<ItemRow[]>`
    SELECT i.id, i.name, i.sku, i."isActive",
      COALESCE(NULLIF(i."costPrice", 0), (SELECT m."unitCost" FROM "StockMovement" m WHERE m."companyId" = ${companyId} AND m."idempotencyKey" = 'OPENING:' || i.id || ':0'), 0) AS "costPrice",
      k."tracksStock", k."canBeInBom", k."canBeProduced", u.name AS "unitName", u."wholeNumbers"
    FROM "Item" i
    JOIN "ItemKind" k ON k.id = i."kindId" AND k."companyId" = ${companyId}
    JOIN "Unit" u ON u.id = i."unitId" AND u."companyId" = ${companyId}
    WHERE i."companyId" = ${companyId} AND i.id = ANY(${ids})`;
  return new Map(rows.map((r) => [r.id, r]));
}

async function onHandOf(tx: StockTx, companyId: string, ids: string[]): Promise<Map<string, Decimal>> {
  const rows = await tx.$queryRaw<{ itemId: string; q: Decimal }[]>`
    SELECT "itemId", SUM(quantity) AS q FROM "StockBalance"
    WHERE "companyId" = ${companyId} AND "itemId" = ANY(${ids}) GROUP BY "itemId"`;
  return new Map(rows.map((r) => [r.itemId, new Decimal(r.q)]));
}

const recipeWith = { lines: { orderBy: { lineNo: "asc" } } } as const;
type RecipeRow = Prisma.RecipeGetPayload<{ include: typeof recipeWith }>;
const orderWith = { lines: { orderBy: { lineNo: "asc" } } } as const;
type OrderRow = Prisma.ProductionOrderGetPayload<{ include: typeof orderWith }>;

async function lockRecipe(tx: StockTx, companyId: string, id: string, lock: boolean): Promise<RecipeRow> {
  const [hit] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Recipe" WHERE id = ${id} AND "companyId" = ${companyId} ${lockClause(lock)}`;
  const row = hit && (await tx.recipe.findFirst({ where: { id }, include: recipeWith }));
  if (!row) throw new ProductionRefusal(refuse.recipeNotFound());
  return row;
}

/** The order, with its row locked on a real write: two clicks on Complete take turns. */
async function lockOrder(tx: StockTx, companyId: string, id: string, lock: boolean): Promise<OrderRow> {
  const [hit] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "ProductionOrder" WHERE id = ${id} AND "companyId" = ${companyId} ${lockClause(lock)}`;
  const row = hit && (await tx.productionOrder.findFirst({ where: { id }, include: orderWith }));
  if (!row) throw new ProductionRefusal(refuse.orderNotFound());
  return row;
}

// ---------- Recipes: rules ----------

type RecipeIn = { outputItemId: string; outputQuantity: Decimal; notes: string; lines: { itemId: string; quantity: Decimal }[] };

/**
 * Every rule a recipe must meet to be saved or reactivated. Call it under the company recipe lock.
 */
async function checkRecipe(tx: StockTx, co: string, v: RecipeIn, selfId?: string): Promise<ItemRow> {
  if (v.lines.length === 0) throw new ProductionRefusal(refuse.noLines());
  if (v.lines.length > MAX_LINES) throw new ProductionRefusal(refuse.tooMany());
  const items = await loadItems(tx, co, unique([v.outputItemId, ...v.lines.map((l) => l.itemId)]));

  const out = items.get(v.outputItemId);
  if (!out) throw new ProductionRefusal(refuse.itemNotFound("outputItemId"));
  if (!out.isActive) throw new ProductionRefusal(refuse.archived(out.name, "outputItemId"));
  if (!out.canBeProduced) throw new ProductionRefusal(refuse.notProducible(out.name));
  if (out.wholeNumbers && !v.outputQuantity.isInteger()) throw new ProductionRefusal(refuse.whole(out.unitName, out.name, "outputQuantity"));

  const seen = new Set<string>();
  v.lines.forEach((l, i) => {
    const field = `lines.${i}.itemId`;
    const it = items.get(l.itemId);
    if (!it) throw new ProductionRefusal(refuse.itemNotFound(field));
    if (it.id === out.id) throw new ProductionRefusal(refuse.selfInput(it.name, field));
    if (seen.has(it.id)) throw new ProductionRefusal(refuse.duplicate(it.name, field));
    seen.add(it.id);
    if (!it.isActive) throw new ProductionRefusal(refuse.archived(it.name, field));
    if (!it.tracksStock) throw new ProductionRefusal(refuse.notTracked(it.name, field));
    if (!it.canBeInBom) throw new ProductionRefusal(refuse.notComponent(it.name, field));
    if (it.wholeNumbers && !l.quantity.isInteger()) throw new ProductionRefusal(refuse.whole(it.unitName, it.name, `lines.${i}.quantity`));
  });

  // No loop: no ingredient may itself be made, through any chain of active recipes, from this item.
  const others = await tx.recipe.findMany({
    where: { isActive: true, ...(selfId ? { NOT: { id: selfId } } : {}) },
    select: { outputItemId: true, lines: { select: { componentItemId: true } } },
  });
  const graph = new Map(others.map((r) => [r.outputItemId, r.lines.map((l) => l.componentItemId)]));
  const closing = findLoop(out.id, v.lines.map((l) => l.itemId), graph);
  if (closing) {
    const at = v.lines.findIndex((l) => l.itemId === closing);
    throw new ProductionRefusal(refuse.cycle(out.name, (items.get(closing) as ItemRow).name, `lines.${at}.itemId`));
  }
  return out;
}

const recipeSnap = (r: { outputItemId: string; outputQuantity: Decimal; notes: string | null; isActive: boolean; lines: { componentItemId: string; quantity: Decimal }[] }) => ({
  outputItemId: r.outputItemId,
  outputQuantity: text(r.outputQuantity),
  notes: r.notes,
  isActive: r.isActive,
  lines: r.lines.map((l) => ({ itemId: l.componentItemId, quantity: text(l.quantity) })),
});

const asRecipeIn = (r: RecipeRow): RecipeIn => ({
  outputItemId: r.outputItemId,
  outputQuantity: r.outputQuantity,
  notes: r.notes ?? "",
  lines: r.lines.map((l) => ({ itemId: l.componentItemId, quantity: l.quantity })),
});

// ---------- Recipes: reading ----------

const by = (names: Map<string, string>, userId: string | null) => ({ userId, name: userId ? (names.get(userId) ?? null) : null });

async function namesOf(client: Db, ids: (string | null)[]) {
  const users = await client.user.findMany({ where: { id: { in: unique(ids.filter((u): u is string => !!u)) } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

async function recipeView(client: Db, role: Role, id: string): Promise<RecipeView> {
  const r = await client.recipe.findFirst({ where: { id }, include: recipeWith });
  if (!r) throw new ProductionRefusal(refuse.recipeNotFound());
  const [items, names] = await Promise.all([
    client.item.findMany({
      where: { id: { in: [r.outputItemId, ...r.lines.map((l) => l.componentItemId)] } },
      select: { id: true, name: true, isActive: true, unitRelation: { select: { name: true, wholeNumbers: true } } },
    }),
    namesOf(client, [r.createdById]),
  ]);
  const item = new Map(items.map((i) => [i.id, i]));
  const out = item.get(r.outputItemId);
  if (!out) throw new ProductionRefusal(refuse.recipeNotFound());
  return {
    id: r.id, version: r.version, isActive: r.isActive,
    outputItem: { id: out.id, name: out.name, unit: out.unitRelation.name, wholeNumbers: out.unitRelation.wholeNumbers, isActive: out.isActive },
    outputQuantity: text(r.outputQuantity),
    notes: r.notes,
    lines: r.lines.map((l) => {
      const it = item.get(l.componentItemId);
      return {
        lineNo: l.lineNo, itemId: l.componentItemId, itemName: it?.name ?? "", unit: it?.unitRelation.name ?? "",
        wholeNumbers: it?.unitRelation.wholeNumbers ?? false, quantity: text(l.quantity), isActive: it?.isActive ?? false,
      };
    }),
    createdBy: by(names, r.createdById),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    can: { edit: true, deactivate: r.isActive && isManager(role), activate: !r.isActive && isManager(role), makeOrder: r.isActive },
  };
}

export function getRecipe(ctx: Ctx, input: unknown): Promise<ProductionResult<RecipeView>> {
  const p = idInput.safeParse(input);
  if (!p.success) return Promise.resolve({ ok: false, error: invalidFrom(p.error.issues) });
  return run(ctx, "production.read", (_ctx, client, role) => recipeView(client, role, p.data.id));
}

export function listRecipes(ctx: Ctx, input: unknown = {}): Promise<ProductionResult<RecipeList>> {
  const f = listRecipesInput.parse(input ?? {});
  return run(ctx, "production.read", async (_ctx, client) => {
    const where: Prisma.RecipeWhereInput = {
      ...(f.status === "all" ? {} : { isActive: f.status === "active" }),
      ...(f.q ? { outputItem: { name: containsText(f.q) } } : {}),
    };
    const [total, rows] = await Promise.all([
      client.recipe.count({ where }),
      client.recipe.findMany({
        where,
        orderBy: [{ outputItem: { name: "asc" } }, { id: "asc" }],
        skip: (f.page - 1) * PRODUCTION_PAGE_SIZE,
        take: PRODUCTION_PAGE_SIZE,
        include: { outputItem: { select: { name: true, unitRelation: { select: { name: true } } } }, _count: { select: { lines: true } } },
      }),
    ]);
    return {
      total, page: f.page, pageSize: PRODUCTION_PAGE_SIZE,
      items: rows.map((r) => ({
        id: r.id, outputItemId: r.outputItemId, outputItemName: r.outputItem.name, unit: r.outputItem.unitRelation.name,
        outputQuantity: text(r.outputQuantity), lineCount: r._count.lines, isActive: r.isActive, version: r.version, updatedAt: r.updatedAt.toISOString(),
      })),
    };
  });
}

const itemOptions = (ctx: Ctx, input: unknown, kind: Prisma.ItemKindWhereInput) => {
  const f = lookupInput.parse(input ?? {});
  return run(ctx, "production.read", async (_ctx, client): Promise<ItemOption[]> => {
    const rows = await client.item.findMany({
      where: { isActive: true, kind: { isActive: true, ...kind }, ...(f.q ? { OR: [{ name: containsText(f.q) }, { sku: containsText(f.q) }] } : {}) },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: f.limit,
      include: { unitRelation: { select: { name: true, wholeNumbers: true } }, recipesMade: { where: { isActive: true }, select: { id: true }, take: 1 } },
    });
    return rows.map((r) => ({ id: r.id, name: r.name, sku: r.sku, unit: r.unitRelation.name, wholeNumbers: r.unitRelation.wholeNumbers, hasActiveRecipe: r.recipesMade.length > 0 }));
  });
};

/** Items whose type can be made in production (the output picker). */
export const searchProducibleItems = (ctx: Ctx, input: unknown) => itemOptions(ctx, input, { canBeProduced: true });
/** Stock-tracked items whose type can go in a recipe (the ingredient picker). */
export const searchComponentItems = (ctx: Ctx, input: unknown) => itemOptions(ctx, input, { canBeInBom: true, tracksStock: true });

// ---------- Recipes: writing ----------

/**
 * Makes a recipe. `requestId` is made once per new recipe: a retry returns the one already made.
 * One active recipe per output item (RECIPE_EXISTS otherwise).
 */
export async function createRecipe(ctx: Ctx, input: unknown): Promise<ProductionResult<SaveRecipeResult>> {
  const p = createRecipeInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "recipe.save", async (ctx, client, role) => {
    const co = ctx.companyId;
    const key = keys.newRecipe(v.requestId);
    const made = await client.$transaction(async (tx) => {
      await lockRecipes(tx, co);
      const done = await tx.recipe.findFirst({ where: { requestKey: key }, select: { id: true } });
      if (done) return { id: done.id, replayed: true };

      const rin: RecipeIn = { ...v, outputQuantity: new Decimal(v.outputQuantity), lines: v.lines.map((l) => ({ itemId: l.itemId, quantity: new Decimal(l.quantity) })) };
      const out = await checkRecipe(tx, co, rin);
      const other = await tx.recipe.findFirst({ where: { outputItemId: out.id, isActive: true }, select: { id: true } });
      if (other) {
        throw new ProductionRefusal(refuse.recipeExists(out.name, other.id));
      }
      const recipe = await tx.recipe.create({
        data: { companyId: co, outputItemId: out.id, requestKey: key, outputQuantity: rin.outputQuantity, notes: v.notes || null, createdById: ctx.userId },
      });
      await tx.recipeLine.createMany({
        data: rin.lines.map((l, i) => ({ companyId: co, recipeId: recipe.id, lineNo: i + 1, componentItemId: l.itemId, quantity: l.quantity })),
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Recipe", entityId: recipe.id, action: "CREATE",
        newValue: recipeSnap({ ...recipe, lines: rin.lines.map((l) => ({ componentItemId: l.itemId, quantity: l.quantity })) }),
      });
      return { id: recipe.id, replayed: false };
    });
    return { recipe: await recipeView(client, role, made.id), changed: !made.replayed, replayed: made.replayed };
  });
}

/** Edits a recipe (send the `version` you loaded). Drafts and completed orders keep what they were made with. */
export async function updateRecipe(ctx: Ctx, input: unknown): Promise<ProductionResult<SaveRecipeResult>> {
  const p = updateRecipeInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "recipe.save", async (ctx, client, role) => {
    const co = ctx.companyId;
    const changed = await client.$transaction(async (tx) => {
      await lockRecipes(tx, co);
      const cur = await lockRecipe(tx, co, v.id, true);
      if (cur.version !== v.version) throw new ProductionRefusal(refuse.stale("recipe"));
      const rin: RecipeIn = {
        outputItemId: cur.outputItemId, outputQuantity: new Decimal(v.outputQuantity), notes: v.notes,
        lines: v.lines.map((l) => ({ itemId: l.itemId, quantity: new Decimal(l.quantity) })),
      };
      await checkRecipe(tx, co, rin, cur.id);
      const next = { ...cur, outputQuantity: rin.outputQuantity, notes: v.notes || null, lines: rin.lines.map((l) => ({ componentItemId: l.itemId, quantity: l.quantity })) };
      if (sameJson(recipeSnap(cur), recipeSnap(next))) return false;

      await tx.recipeLine.deleteMany({ where: { recipeId: cur.id } });
      await tx.recipeLine.createMany({
        data: rin.lines.map((l, i) => ({ companyId: co, recipeId: cur.id, lineNo: i + 1, componentItemId: l.itemId, quantity: l.quantity })),
      });
      await tx.recipe.updateMany({ where: { id: cur.id }, data: { outputQuantity: rin.outputQuantity, notes: next.notes, version: { increment: 1 } } });
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Recipe", entityId: cur.id, action: "UPDATE", oldValue: recipeSnap(cur), newValue: recipeSnap(next) });
      return true;
    });
    return { recipe: await recipeView(client, role, v.id), changed, replayed: false };
  });
}

/** Deactivates or reactivates a recipe (owner/admin). Reactivating runs every save rule again. */
export async function setRecipeActive(ctx: Ctx, input: unknown): Promise<ProductionResult<SaveRecipeResult>> {
  const p = setRecipeActiveInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id, isActive } = p.data;
  return run(ctx, "recipe.deactivate", async (ctx, client, role) => {
    const co = ctx.companyId;
    const changed = await client.$transaction(async (tx) => {
      await lockRecipes(tx, co);
      const cur = await lockRecipe(tx, co, id, true);
      if (cur.isActive === isActive) return false;
      if (isActive) {
        const out = await checkRecipe(tx, co, asRecipeIn(cur), cur.id);
        const other = await tx.recipe.findFirst({ where: { outputItemId: out.id, isActive: true, NOT: { id } }, select: { id: true } });
        if (other) {
          throw new ProductionRefusal(refuse.recipeExists(out.name, other.id));
        }
      }
      await tx.recipe.updateMany({ where: { id }, data: { isActive, version: { increment: 1 } } });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Recipe", entityId: id, action: isActive ? "ACTIVATE" : "DEACTIVATE",
        oldValue: { isActive: cur.isActive }, newValue: { isActive },
      });
      return true;
    });
    return { recipe: await recipeView(client, role, id), changed, replayed: false };
  });
}

// ---------- Orders: scaling ----------

type Spec = { lineNo: number; role: "CONSUME" | "PRODUCE"; itemId: string; itemName: string; unitName: string; wholeNumbers: boolean; recipeQuantity: Decimal | null };

/**
 * An order's lines at a quantity, worked from the recipe's own quantities: each ingredient is
 * recipe quantity x order quantity / recipe output quantity, rounded half-up to 3 decimals.
 * One that rounds to 0, is too large, or isn't whole in a whole-number unit refuses the order.
 */
function scaleLines(specs: Spec[], quantity: Decimal, recipeOutputQuantity: Decimal): DraftLine[] {
  return specs.map((s) => {
    const q = s.role === "PRODUCE" ? quantity : scaleQuantity(s.recipeQuantity as Decimal, quantity, recipeOutputQuantity);
    if (q.isZero()) throw new ProductionRefusal(refuse.tooSmall(s.itemName, "quantity"));
    if (q.gt(MAX_SCALED)) throw new ProductionRefusal(refuse.tooLarge(s.itemName, "quantity"));
    if (s.wholeNumbers && !q.isInteger()) throw new ProductionRefusal(refuse.whole(s.unitName, s.itemName, "quantity"));
    return {
      lineNo: s.lineNo, role: s.role, itemId: s.itemId, itemName: s.itemName, unitName: s.unitName,
      quantity: text(q), recipeQuantity: s.recipeQuantity ? text(s.recipeQuantity) : null,
    };
  });
}

/** The recipe's ingredients, then the item made, as order line specs. */
function specsFromRecipe(recipe: { lines: { componentItemId: string; quantity: Decimal }[] }, out: ItemRow, items: Map<string, ItemRow>): Spec[] {
  const specs: Spec[] = recipe.lines.map((l, i) => {
    const it = items.get(l.componentItemId) as ItemRow;
    return { lineNo: i + 1, role: "CONSUME", itemId: it.id, itemName: it.name, unitName: it.unitName, wholeNumbers: it.wholeNumbers, recipeQuantity: l.quantity };
  });
  specs.push({ lineNo: specs.length + 1, role: "PRODUCE", itemId: out.id, itemName: out.name, unitName: out.unitName, wholeNumbers: out.wholeNumbers, recipeQuantity: null });
  return specs;
}

const lineData = (co: string, orderId: string, lines: DraftLine[]) =>
  lines.map((l) => ({
    companyId: co, orderId, lineNo: l.lineNo, role: l.role, itemId: l.itemId, itemName: l.itemName, unitName: l.unitName,
    quantity: new Decimal(l.quantity), recipeQuantity: l.recipeQuantity ? new Decimal(l.recipeQuantity) : null,
  }));

const orderSnap = (o: { quantity: Decimal; recipeId: string; recipeVersion: number }, lines: { itemId: string; quantity: string }[]) => ({
  quantity: text(o.quantity), recipeId: o.recipeId, recipeVersion: o.recipeVersion, lines,
});

// ---------- Orders: reading ----------

/** Each part at its item's cost price today; `excludes` names the parts that have none. The output line is left at zero. */
function costLines(lines: { role: "CONSUME" | "PRODUCE"; itemId: string; itemName: string; quantity: Decimal }[], items: Map<string, ItemRow>) {
  const costs = lines.map((l) => {
    if (l.role === "PRODUCE") return { unitCost: new Decimal(0), lineCost: new Decimal(0) };
    const unitCost = items.get(l.itemId)?.costPrice ?? new Decimal(0);
    return { unitCost, lineCost: round2(l.quantity.mul(unitCost)) };
  });
  const componentCost = costs.reduce((sum, c, i) => (lines[i].role === "CONSUME" ? sum.plus(c.lineCost) : sum), new Decimal(0));
  const excludes = lines.filter((l, i) => l.role === "CONSUME" && costs[i].unitCost.isZero()).map((l) => l.itemName);
  return { costs, componentCost, excludes };
}

async function orderView(client: Db, role: Role, id: string): Promise<OrderView> {
  const o = await client.productionOrder.findFirst({ where: { id }, include: orderWith });
  if (!o) throw new ProductionRefusal(refuse.orderNotFound());
  const draft = o.status === "DRAFT";
  const [names, active] = await Promise.all([
    namesOf(client, [o.createdById, o.completedById, o.cancelledById]),
    draft ? client.recipe.findFirst({ where: { outputItemId: o.outputItemId, isActive: true }, select: { id: true, version: true } }) : null,
  ]);
  const estimate = draft ? costLines(o.lines, await loadItems(client, o.companyId, unique(o.lines.map((l) => l.itemId)))) : null;
  const changed = draft && (!active || active.id !== o.recipeId || active.version !== o.recipeVersion);
  const done = o.status === "COMPLETED";
  const view: OrderView = {
    id: o.id, status: o.status, number: o.number, version: o.version,
    recipeId: o.recipeId, recipeVersion: o.recipeVersion, recipeOutputQuantity: text(o.recipeOutputQuantity), recipeChanged: changed,
    outputItemId: o.outputItemId, outputItemName: o.outputItemName, outputUnitName: o.outputUnitName,
    quantity: text(o.quantity),
    componentCost: o.componentCost && text(o.componentCost),
    estimatedCost: estimate && text(estimate.componentCost),
    costExcludes: estimate ? estimate.excludes : o.completedAt || o.number ? o.lines.filter((l) => l.role === "CONSUME" && l.unitCost && l.unitCost.isZero()).map((l) => l.itemName) : [],
    lines: o.lines.map((l, i) => {
      const est = estimate && l.role === "CONSUME" ? estimate.costs[i] : null; // a draft shows its parts at today's prices
      return {
        lineNo: l.lineNo, role: l.role, itemId: l.itemId, itemName: l.itemName, unitName: l.unitName, quantity: text(l.quantity),
        recipeQuantity: l.recipeQuantity && text(l.recipeQuantity),
        unitCost: est ? text(est.unitCost) : l.unitCost && text(l.unitCost), lineCost: est ? text(est.lineCost) : l.lineCost && text(l.lineCost),
      };
    }),
    cancelReason: o.cancelReason,
    discarded: o.status === "CANCELLED" && !o.number,
    createdBy: by(names, o.createdById), createdAt: o.createdAt.toISOString(),
    completedBy: o.completedAt ? by(names, o.completedById) : null, completedAt: o.completedAt?.toISOString() ?? null,
    cancelledBy: o.cancelledAt ? by(names, o.cancelledById) : null, cancelledAt: o.cancelledAt?.toISOString() ?? null,
    source: o.source, agentId: o.agentId,
    can: { editQuantity: draft, refresh: draft && !!active && changed, complete: draft, discard: draft, cancel: done && isManager(role) },
  };
  if (canSeeCosts(role)) return view;
  return {
    ...view, componentCost: null, estimatedCost: null, costExcludes: [],
    lines: view.lines.map((l) => ({ ...l, unitCost: null, lineCost: null })),
  };
}

export function getOrder(ctx: Ctx, input: unknown): Promise<ProductionResult<OrderView>> {
  const p = idInput.safeParse(input);
  if (!p.success) return Promise.resolve({ ok: false, error: invalidFrom(p.error.issues) });
  return run(ctx, "production.read", (_ctx, client, role) => orderView(client, role, p.data.id));
}

export function listOrders(ctx: Ctx, input: unknown = {}): Promise<ProductionResult<OrderList>> {
  const f = listOrdersInput.parse(input ?? {});
  return run(ctx, "production.read", async (_ctx, client, role) => {
    const where: Prisma.ProductionOrderWhereInput = {
      ...(f.status === "all" ? {} : { status: f.status }),
      ...(f.q ? { OR: [{ number: containsText(f.q) }, { outputItemName: containsText(f.q) }] } : {}),
    };
    const [total, rows] = await Promise.all([
      client.productionOrder.count({ where }),
      client.productionOrder.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (f.page - 1) * PRODUCTION_PAGE_SIZE, take: PRODUCTION_PAGE_SIZE }),
    ]);
    return {
      total, page: f.page, pageSize: PRODUCTION_PAGE_SIZE,
      items: rows.map((o) => ({
        id: o.id, status: o.status, number: o.number, outputItemName: o.outputItemName, recipeName: o.outputItemName, unit: o.outputUnitName, quantity: text(o.quantity),
        componentCost: canSeeCosts(role) ? o.componentCost && text(o.componentCost) : null, createdAt: o.createdAt.toISOString(), completedAt: o.completedAt?.toISOString() ?? null,
      })),
    };
  });
}

// ---------- Orders: drafts ----------

/**
 * Makes a draft order from the item's active recipe, with the ingredient quantities scaled to
 * `quantity`. `requestId` is made once per new order: a retry (or double click) returns the one
 * already made. With dryRun it only works out the lines.
 */
export async function createOrder(ctx: Ctx, input: unknown): Promise<ProductionResult<SaveOrderResult>> {
  const p = createOrderInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "order.save", async (ctx, client, role) => {
    const co = ctx.companyId;
    const quantity = new Decimal(v.quantity);
    const key = keys.newOrder(v.requestId);

    const work = async (tx: StockTx) => {
      const lock = !v.dryRun;
      if (lock) {
        const done = await tx.productionOrder.findFirst({ where: { requestKey: key }, select: { id: true, outputItemId: true, quantity: true } });
        if (done && (done.outputItemId !== v.outputItemId || !done.quantity.equals(quantity))) throw new ProductionRefusal(refuse.keyReused());
        if (done) return { id: done.id, lines: [] as DraftLine[], replayed: true };
      }
      const out = (await loadItems(tx, co, [v.outputItemId])).get(v.outputItemId);
      if (!out) throw new ProductionRefusal(refuse.itemNotFound("outputItemId"));
      if (!out.isActive) throw new ProductionRefusal(refuse.archived(out.name, "outputItemId"));
      // The recipe is held FOR SHARE until commit: it can't be edited between reading it and storing its version.
      const [rec] = await tx.$queryRaw<{ id: string; version: number; outputQuantity: Decimal }[]>`
        SELECT id, version, "outputQuantity" FROM "Recipe"
        WHERE "companyId" = ${co} AND "outputItemId" = ${out.id} AND "isActive" ORDER BY id LIMIT 1 ${lock ? Prisma.sql`FOR SHARE` : Prisma.empty}`;
      if (!rec) throw new ProductionRefusal(refuse.noRecipe(out.name));
      const rLines = await tx.recipeLine.findMany({ where: { recipeId: rec.id }, orderBy: { lineNo: "asc" } });
      const items = await loadItems(tx, co, rLines.map((l) => l.componentItemId));
      const recipeOut = new Decimal(rec.outputQuantity);
      const lines = scaleLines(specsFromRecipe({ lines: rLines }, out, items), quantity, recipeOut);
      if (!lock) return { id: null, lines, replayed: false };

      const order = await tx.productionOrder.create({
        data: {
          companyId: co, recipeId: rec.id, recipeVersion: rec.version, recipeOutputQuantity: recipeOut,
          outputItemId: out.id, outputItemName: out.name, outputUnitName: out.unitName, quantity,
          requestKey: key, createdById: ctx.userId, ...sourceOf(ctx),
        },
      });
      await tx.productionOrderLine.createMany({ data: lineData(co, order.id, lines) });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "ProductionOrder", entityId: order.id, action: "CREATE",
        newValue: { ...orderSnap(order, lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity }))), outputItemId: out.id },
      });
      return { id: order.id, lines, replayed: false };
    };

    const r = v.dryRun ? await work(client) : await client.$transaction(work);
    return { order: r.id ? await orderView(client, role, r.id) : null, lines: r.lines, changed: !r.replayed, replayed: r.replayed };
  });
}

/** Changes a draft's quantity; every ingredient is rescaled from the recipe's own quantities. */
export async function updateOrderQuantity(ctx: Ctx, input: unknown): Promise<ProductionResult<SaveOrderResult>> {
  const p = orderQuantityInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "order.save", async (ctx, client, role) => {
    const co = ctx.companyId;
    const quantity = new Decimal(v.quantity);
    const r = await client.$transaction(async (tx) => {
      const cur = await lockOrder(tx, co, v.id, true);
      if (cur.status !== "DRAFT") throw new ProductionRefusal(refuse.notDraft());
      if (cur.version !== v.version) throw new ProductionRefusal(refuse.stale("order"));
      const items = await loadItems(tx, co, cur.lines.map((l) => l.itemId));
      const specs: Spec[] = cur.lines.map((l) => ({
        lineNo: l.lineNo, role: l.role, itemId: l.itemId, itemName: l.itemName, unitName: l.unitName,
        wholeNumbers: items.get(l.itemId)?.wholeNumbers ?? false, recipeQuantity: l.recipeQuantity,
      }));
      const lines = scaleLines(specs, quantity, cur.recipeOutputQuantity);
      if (cur.quantity.equals(quantity)) return { lines, changed: false };

      await tx.productionOrderLine.deleteMany({ where: { orderId: cur.id } });
      await tx.productionOrderLine.createMany({ data: lineData(co, cur.id, lines) });
      await tx.productionOrder.updateMany({ where: { id: cur.id }, data: { quantity, version: { increment: 1 } } });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "ProductionOrder", entityId: cur.id, action: "UPDATE",
        oldValue: orderSnap(cur, cur.lines.map((l) => ({ itemId: l.itemId, quantity: text(l.quantity) }))),
        newValue: orderSnap({ ...cur, quantity }, lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity }))),
      });
      return { lines, changed: true };
    });
    return { order: await orderView(client, role, v.id), lines: r.lines, changed: r.changed, replayed: false };
  });
}

/** Rebuilds a draft from the item's current active recipe (after the recipe was edited or replaced). */
export async function refreshOrderFromRecipe(ctx: Ctx, input: unknown): Promise<ProductionResult<SaveOrderResult>> {
  const p = orderRefInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "order.save", async (ctx, client, role) => {
    const co = ctx.companyId;
    const r = await client.$transaction(async (tx) => {
      const cur = await lockOrder(tx, co, v.id, true);
      if (cur.status !== "DRAFT") throw new ProductionRefusal(refuse.notDraft());
      if (cur.version !== v.version) throw new ProductionRefusal(refuse.stale("order"));
      const out = (await loadItems(tx, co, [cur.outputItemId])).get(cur.outputItemId) as ItemRow;
      const [rec] = await tx.$queryRaw<{ id: string; version: number; outputQuantity: Decimal }[]>`
        SELECT id, version, "outputQuantity" FROM "Recipe"
        WHERE "companyId" = ${co} AND "outputItemId" = ${cur.outputItemId} AND "isActive" ORDER BY id LIMIT 1 FOR SHARE`;
      if (!rec) throw new ProductionRefusal(refuse.noRecipe(cur.outputItemName));
      if (rec.id === cur.recipeId && rec.version === cur.recipeVersion) return { lines: [] as DraftLine[], changed: false };

      const rLines = await tx.recipeLine.findMany({ where: { recipeId: rec.id }, orderBy: { lineNo: "asc" } });
      const items = await loadItems(tx, co, rLines.map((l) => l.componentItemId));
      const recipeOut = new Decimal(rec.outputQuantity);
      const lines = scaleLines(specsFromRecipe({ lines: rLines }, out, items), cur.quantity, recipeOut);
      await tx.productionOrderLine.deleteMany({ where: { orderId: cur.id } });
      await tx.productionOrderLine.createMany({ data: lineData(co, cur.id, lines) });
      await tx.productionOrder.updateMany({
        where: { id: cur.id },
        data: { recipeId: rec.id, recipeVersion: rec.version, recipeOutputQuantity: recipeOut, version: { increment: 1 } },
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "ProductionOrder", entityId: cur.id, action: "UPDATE",
        oldValue: orderSnap(cur, cur.lines.map((l) => ({ itemId: l.itemId, quantity: text(l.quantity) }))),
        newValue: orderSnap({ ...cur, recipeId: rec.id, recipeVersion: rec.version }, lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity }))),
      });
      return { lines, changed: true };
    });
    return { order: await orderView(client, role, v.id), lines: r.lines, changed: r.changed, replayed: false };
  });
}

/** Discards a draft: it is kept as Cancelled with no number. Any member may. */
export async function discardOrder(ctx: Ctx, input: unknown): Promise<ProductionResult<{ order: OrderView; replayed: boolean }>> {
  const p = orderRefInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "order.discard", async (ctx, client, role) => {
    const co = ctx.companyId;
    const replayed = await client.$transaction(async (tx) => {
      const cur = await lockOrder(tx, co, v.id, true);
      if (cur.status === "CANCELLED" && !cur.number) return true;
      if (cur.status !== "DRAFT") throw new ProductionRefusal(refuse.notDraft());
      if (cur.version !== v.version) throw new ProductionRefusal(refuse.stale("order"));
      await tx.productionOrder.updateMany({
        where: { id: cur.id },
        data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: ctx.userId, version: { increment: 1 } },
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "ProductionOrder", entityId: cur.id, action: "DISCARD",
        oldValue: { status: "DRAFT" }, newValue: { status: "CANCELLED" },
      });
      return false;
    });
    return { order: await orderView(client, role, v.id), replayed };
  });
}

// ---------- Orders: stock ----------

/** Where each line's stock stands before and after the order (or its cancellation, with `back`). */
function stockLines(
  lines: { lineNo: number; role: "CONSUME" | "PRODUCE"; itemId: string; itemName: string; unitName: string; quantity: Decimal }[],
  onHand: Map<string, Decimal>,
  back = false
): StockCheckLine[] {
  return lines.map((l) => {
    const before = onHand.get(l.itemId) ?? new Decimal(0);
    const adds = (l.role === "PRODUCE") !== back;
    const after = adds ? before.plus(l.quantity) : before.minus(l.quantity);
    return {
      lineNo: l.lineNo, role: l.role, itemId: l.itemId, itemName: l.itemName, unit: l.unitName, needed: text(l.quantity),
      onHand: text(before), onHandAfter: text(after), shortBy: text(after.isNegative() ? after.neg() : new Decimal(0)),
    };
  });
}

const shortOf = (lines: StockCheckLine[]) => lines.filter((l) => !new Decimal(l.shortBy).isZero());

function insufficient(short: StockCheckLine[]): ProductionRefusal {
  const details: Record<string, string> = {};
  for (const l of short) details[`lines.${l.lineNo - 1}.quantity`] = `Short of ${l.itemName}: need ${l.needed} ${l.unit}, have ${l.onHand}.`;
  return new ProductionRefusal({
    code: "INSUFFICIENT_STOCK",
    message: `Not enough stock to make this: ${short.map((l) => `${l.itemName} (short by ${l.shortBy} ${l.unit})`).join(", ")}.`,
    details,
  });
}

/** A ledger refusal as ours; the ledger's codes we share pass through. */
function ledgerRefusal(e: StockRefusal, lineNo: number): ProductionRefusal {
  const code = (PRODUCTION_ERROR_CODES as readonly string[]).includes(e.error.code) ? (e.error.code as ProductionError["code"]) : "INVALID_INPUT";
  return new ProductionRefusal({ code, message: e.error.message, field: `lines.${lineNo - 1}.quantity` });
}

/** What completing would do, without locks or writes: per line the stock needed, on hand and any shortage. */
export function previewCompletion(ctx: Ctx, input: unknown): Promise<ProductionResult<CompletionPreview>> {
  const p = idInput.safeParse(input);
  if (!p.success) return Promise.resolve({ ok: false, error: invalidFrom(p.error.issues) });
  return run(ctx, "production.read", async (ctx, client, role) => {
    const cur = await lockOrder(client, ctx.companyId, p.data.id, false);
    const onHand = await onHandOf(client, ctx.companyId, unique(cur.lines.map((l) => l.itemId)));
    const lines = stockLines(cur.lines, onHand);
    const items = await loadItems(client, ctx.companyId, unique(cur.lines.map((l) => l.itemId)));
    return { ok: shortOf(lines).length === 0, lines, shortages: shortOf(lines), costExcludes: canSeeCosts(role) ? costLines(cur.lines, items).excludes : [] };
  });
}

/**
 * Completes a draft in one transaction: takes the ingredients out and puts the output in, freezes
 * the costs and gives the order its number. A shortage refuses the whole order, naming every
 * short item. Completing again returns the same result (replayed). With dryRun it checks only.
 */
export async function completeOrder(ctx: Ctx, input: unknown): Promise<ProductionResult<CompleteResult>> {
  const p = completeInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id, dryRun } = p.data;
  return run(ctx, "order.complete", async (ctx, client, role) => {
    const co = ctx.companyId;
    const work = async (tx: StockTx) => {
      const lock = !dryRun;
      const cur = await lockOrder(tx, co, id, lock);
      if (cur.status === "COMPLETED") return { replayed: true, lines: [] as StockCheckLine[], costExcludes: [] as string[] };
      if (cur.status === "CANCELLED") throw new ProductionRefusal(refuse.notDraft());
      if (cur.version !== p.data.version) throw new ProductionRefusal(refuse.stale("order"));
      // Held FOR SHARE to commit, as createOrder does: the recipe can't be archived between this check and the posting.
      const [recipe] = await tx.$queryRaw<{ isActive: boolean }[]>`
        SELECT "isActive" FROM "Recipe" WHERE id = ${cur.recipeId} AND "companyId" = ${co} ${lock ? Prisma.sql`FOR SHARE` : Prisma.empty}`;
      if (!recipe?.isActive) throw new ProductionRefusal(refuse.recipeInactive(cur.outputItemName));

      const ids = unique(cur.lines.map((l) => l.itemId));
      if (lock) await lockItems(tx, co, ids);
      const items = await loadItems(tx, co, ids);
      for (const l of cur.lines) {
        const it = items.get(l.itemId);
        const field = `lines.${l.lineNo - 1}.quantity`;
        if (!it) throw new ProductionRefusal(refuse.itemNotFound(field));
        if (!it.isActive) throw new ProductionRefusal(refuse.archived(it.name, field));
        if (!it.tracksStock) throw new ProductionRefusal(refuse.notTracked(it.name, field));
        if (it.wholeNumbers && !l.quantity.isInteger()) throw new ProductionRefusal(refuse.whole(it.unitName, it.name, field));
      }
      const check = stockLines(cur.lines, await onHandOf(tx, co, ids));
      const short = shortOf(check);
      if (short.length) throw insufficient(short);
      const { costs, componentCost, excludes } = costLines(cur.lines, items);
      if (dryRun) return { replayed: false, lines: check, costExcludes: excludes };

      // Costs, frozen now: ingredients at their cost price today, the output at their total spread over its quantity.
      cur.lines.forEach((l, i) => {
        if (l.role === "PRODUCE") costs[i] = { unitCost: round4(componentCost.div(l.quantity)), lineCost: componentCost };
      });

      const note = `Production of ${text(cur.quantity)} ${cur.outputUnitName} of ${cur.outputItemName}`;
      const moves: MovementLine[] = cur.lines.map((l, i) => ({
        itemId: l.itemId, quantity: l.role === "PRODUCE" ? l.quantity : l.quantity.neg(),
        type: l.role === "PRODUCE" ? "PRODUCTION_IN" : "PRODUCTION_OUT", refType: REF.PRODUCTION, refId: cur.id,
        idempotencyKey: keys.stock(cur.id, l.lineNo), note,
        // a part with no cost price makes the total partial, so the output movement gets no cost rather than a wrong one
        unitCost: l.role === "PRODUCE" && excludes.length ? null : costs[i].unitCost,
      }));
      await postMovements(tx, ctx, moves, {}).catch((e) => {
        throw e instanceof StockRefusal ? ledgerRefusal(e, cur.lines[e.index].lineNo) : e;
      });

      await tx.$executeRaw`
        UPDATE "ProductionOrderLine" l SET "unitCost" = c.uc, "lineCost" = c.lc
        FROM unnest(${cur.lines.map((l) => l.lineNo)}::int[], ${costs.map((c) => text(c.unitCost))}::numeric[], ${costs.map((c) => text(c.lineCost))}::numeric[]) AS c(n, uc, lc)
        WHERE l."orderId" = ${id} AND l."companyId" = ${co} AND l."lineNo" = c.n`;

      // The number last: its row lock lasts to commit, so numbers have no gaps.
      const now = new Date();
      const period = financialYear(now);
      const number = formatNumber("PRD", period, await takeNumber(tx, co, "PRODUCTION", period));
      await tx.productionOrder.updateMany({
        where: { id },
        data: { status: "COMPLETED", number, componentCost, completedAt: now, completedById: ctx.userId, version: { increment: 1 } },
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "ProductionOrder", entityId: id, action: "COMPLETE",
        oldValue: { status: "DRAFT" },
        newValue: { status: "COMPLETED", number, componentCost: text(componentCost), quantity: text(cur.quantity), lines: check.map((l) => ({ itemId: l.itemId, role: l.role, quantity: l.needed })) },
      });
      return { replayed: false, lines: check, costExcludes: excludes };
    };

    const done = dryRun ? await work(client) : await client.$transaction(work);
    return { order: await orderView(client, role, id), lines: done.lines, costExcludes: canSeeCosts(role) ? done.costExcludes : [], replayed: done.replayed };
  });
}

/**
 * Cancels a completed order (owner/admin): puts the ingredients back and takes the output out, at
 * the same costs, and keeps the order as Cancelled. Refused with OUTPUT_IN_USE, changing nothing,
 * when some of what it made has already been used or sold. With dryRun it checks only.
 */
export async function cancelOrder(ctx: Ctx, input: unknown): Promise<ProductionResult<CancelResult>> {
  const p = cancelInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id, dryRun, reason } = p.data;
  return run(ctx, "order.cancel", async (ctx, client, role) => {
    const co = ctx.companyId;
    const work = async (tx: StockTx) => {
      const lock = !dryRun;
      const cur = await lockOrder(tx, co, id, lock);
      if (cur.status === "CANCELLED" && cur.number) return { replayed: true, lines: [] as StockCheckLine[] };
      if (cur.status !== "COMPLETED") throw new ProductionRefusal(refuse.notCompleted());
      if (cur.version !== p.data.version) throw new ProductionRefusal(refuse.stale("order"));

      // What the order posted is what comes back, whatever the items are like now.
      const posted = await tx.stockMovement.findMany({ where: { refType: REF.PRODUCTION, refId: cur.id } });
      const byLine = new Map(posted.map((m) => [Number(m.idempotencyKey?.split(":")[2]), m]));
      const back = cur.lines.flatMap((l) => {
        const m = byLine.get(l.lineNo);
        return m ? [{ l, m }] : [];
      });
      if (back.length !== cur.lines.length) throw new Error(`Order ${cur.number} has ${cur.lines.length} lines but ${back.length} stock lines; not cancelled.`);
      const ids = unique(back.map(({ m }) => m.itemId));
      if (lock) await lockItems(tx, co, ids);
      const check = stockLines(back.map(({ l }) => l), await onHandOf(tx, co, ids), true);
      back.forEach(({ l, m }, i) => {
        if (m.quantity.isPositive() && new Decimal(check[i].shortBy).gt(0)) {
          throw new ProductionRefusal(refuse.outputInUse(l.itemName, check[i].onHand, text(m.quantity), l.unitName));
        }
      });
      const moves: MovementLine[] = back.map(({ l, m }) => ({
        itemId: m.itemId, quantity: m.quantity.neg(), type: m.quantity.isPositive() ? "PRODUCTION_OUT" : "PRODUCTION_IN",
        refType: REF.PRODUCTION_CANCEL, refId: cur.id, idempotencyKey: keys.stockBack(cur.id, l.lineNo),
        note: `Cancelled production ${cur.number}`, unitCost: m.unitCost,
      }));
      await postMovements(tx, ctx, moves, { dryRun, reversing: true }).catch((e) => {
        throw e instanceof StockRefusal ? ledgerRefusal(e, back[e.index].l.lineNo) : e;
      });
      if (dryRun) return { replayed: false, lines: check };

      await tx.productionOrder.updateMany({
        where: { id },
        data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: ctx.userId, cancelReason: reason, version: { increment: 1 } },
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "ProductionOrder", entityId: id, action: "CANCEL",
        oldValue: { status: "COMPLETED", number: cur.number }, newValue: { status: "CANCELLED", reason },
      });
      return { replayed: false, lines: check };
    };

    const done = dryRun ? await work(client) : await client.$transaction(work);
    return { order: await orderView(client, role, id), lines: done.lines, replayed: done.replayed };
  });
}
