import { Prisma, type Role } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import type { db } from "@/backend/database/db";
import { canSeeCosts, isManager, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { byStatus, containsText } from "@/backend/lib/filters";
import { sameJson } from "@/backend/lib/json";
import { round2, round4 } from "@/backend/lib/money";
import { financialYear, formatNumber, takeNumber } from "@/backend/lib/numbering";
import { runService } from "@/backend/lib/service-run";
import { lockItems, postMovements, type MovementLine, type StockTx } from "@/backend/modules/stock/service";
import { StockRefusal } from "@/backend/modules/stock/schema";
import { todayIst } from "@/backend/modules/payments/schema";
import { lockRecipes } from "./lock";
import {
  cancelInput,
  cancelRunInput,
  closeOrderInput,
  completeInput,
  createOrderInput,
  createRecipeInput,
  findLoop,
  finishRunInput,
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
  type RunPreview,
  type RunView,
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

const day = (d: Date) => d.toISOString().slice(0, 10);
const runOf = (key: string | null) => Number(key?.split(":")[3] ?? 1);

/** What the order's runs posted to stock. */
const postedBy = (tx: StockTx, orderId: string) => tx.stockMovement.findMany({ where: { refType: REF.PRODUCTION, refId: orderId } });
type Posted = Awaited<ReturnType<typeof postedBy>>;

/** Per part line: quantity and cost taken by the given runs. unitCost is the one price they share, else the average. */
function usedByLine(posted: Posted, runNos: Set<number>) {
  const out = new Map<number, { quantity: Decimal; cost: Decimal; prices: Decimal[] }>();
  for (const m of posted) {
    if (!m.quantity.isNegative() || !runNos.has(runOf(m.idempotencyKey))) continue;
    const lineNo = Number(m.idempotencyKey?.split(":")[2]);
    const at = out.get(lineNo) ?? { quantity: new Decimal(0), cost: new Decimal(0), prices: [] };
    const price = m.unitCost ?? new Decimal(0);
    out.set(lineNo, { quantity: at.quantity.minus(m.quantity), cost: at.cost.plus(round2(m.quantity.neg().mul(price))), prices: [...at.prices, price] });
  }
  return new Map([...out].map(([n, u]) => [n, { ...u, unitCost: u.prices.every((p) => p.equals(u.prices[0])) ? u.prices[0] : round4(u.cost.div(u.quantity)) }]));
}

function totalsOf(runs: { status: string; goodQuantity: Decimal; rejectedQuantity: Decimal; materialCost: Decimal }[]) {
  const active = runs.filter((r) => r.status === "ACTIVE");
  const sum = (f: (r: (typeof active)[number]) => Decimal) => active.reduce((a, r) => a.plus(f(r)), new Decimal(0));
  return { count: active.length, good: sum((r) => r.goodQuantity), rejected: sum((r) => r.rejectedQuantity), cost: sum((r) => r.materialCost) };
}

async function orderView(client: Db, role: Role, id: string): Promise<OrderView> {
  const o = await client.productionOrder.findFirst({ where: { id }, include: { ...orderWith, runs: { orderBy: { runNo: "asc" } } } });
  if (!o) throw new ProductionRefusal(refuse.orderNotFound());
  const draft = o.status === "DRAFT";
  const partDone = o.status === "PART_DONE";
  const [names, active, posted, out] = await Promise.all([
    namesOf(client, [o.createdById, o.completedById, o.cancelledById, o.closedById, ...o.runs.flatMap((r) => [r.createdById, r.cancelledById])]),
    draft ? client.recipe.findFirst({ where: { outputItemId: o.outputItemId, isActive: true }, select: { id: true, version: true } }) : null,
    o.runs.length ? postedBy(client, id) : ([] as Posted),
    client.item.findFirst({ where: { id: o.outputItemId }, select: { costPrice: true } }),
  ]);
  const estimate = draft ? costLines(o.lines, await loadItems(client, o.companyId, unique(o.lines.map((l) => l.itemId)))) : null;
  const changed = draft && (!active || active.id !== o.recipeId || active.version !== o.recipeVersion);
  const totals = totalsOf(o.runs);
  const used = usedByLine(posted, new Set(o.runs.filter((r) => r.status === "ACTIVE").map((r) => r.runNo)));
  const excluded = (l: (typeof o.lines)[number]) => (used.has(l.lineNo) ? used.get(l.lineNo)!.prices.some((p) => p.isZero()) : !!l.unitCost?.isZero());
  const manager = isManager(role);
  const runs: RunView[] = o.runs.map((r) => ({
    runNo: r.runNo, status: r.status, date: day(r.date), good: text(r.goodQuantity), rejected: text(r.rejectedQuantity),
    cost: text(r.materialCost), costPerPiece: r.goodQuantity.isZero() ? null : text(round4(r.materialCost.div(r.goodQuantity))),
    note: r.note, by: by(names, r.createdById), createdAt: r.createdAt.toISOString(),
    cancelledBy: r.cancelledAt ? by(names, r.cancelledById) : null, cancelledAt: r.cancelledAt?.toISOString() ?? null, cancelReason: r.cancelReason,
  }));
  const view: OrderView = {
    id: o.id, status: o.status, number: o.number, version: o.version,
    recipeId: o.recipeId, recipeVersion: o.recipeVersion, recipeOutputQuantity: text(o.recipeOutputQuantity), recipeChanged: changed,
    outputItemId: o.outputItemId, outputItemName: o.outputItemName, outputUnitName: o.outputUnitName,
    quantity: text(o.quantity),
    componentCost: o.componentCost && text(o.componentCost),
    estimatedCost: estimate && text(estimate.componentCost),
    costExcludes: estimate ? estimate.excludes : o.number ? o.lines.filter((l) => l.role === "CONSUME" && excluded(l)).map((l) => l.itemName) : [],
    lines: o.lines.map((l, i) => {
      const est = estimate && l.role === "CONSUME" ? estimate.costs[i] : null; // a draft shows its parts at today's prices
      return {
        lineNo: l.lineNo, role: l.role, itemId: l.itemId, itemName: l.itemName, unitName: l.unitName, quantity: text(l.quantity),
        recipeQuantity: l.recipeQuantity && text(l.recipeQuantity),
        unitCost: est ? text(est.unitCost) : l.unitCost && text(l.unitCost), lineCost: est ? text(est.lineCost) : l.lineCost && text(l.lineCost),
        used: draft ? null : text(l.role === "PRODUCE" ? totals.good : (used.get(l.lineNo)?.quantity ?? new Decimal(0))),
      };
    }),
    cancelReason: o.cancelReason,
    discarded: o.status === "CANCELLED" && !o.number,
    createdBy: by(names, o.createdById), createdAt: o.createdAt.toISOString(),
    completedBy: o.completedAt ? by(names, o.completedById) : null, completedAt: o.completedAt?.toISOString() ?? null,
    cancelledBy: o.cancelledAt ? by(names, o.cancelledById) : null, cancelledAt: o.cancelledAt?.toISOString() ?? null,
    source: o.source, agentId: o.agentId,
    madeQuantity: text(totals.good), rejectedQuantity: text(totals.rejected),
    leftQuantity: text(draft || partDone ? o.quantity.minus(totals.good) : new Decimal(0)),
    runs,
    closed: o.closedAt ? { by: by(names, o.closedById), at: o.closedAt.toISOString(), reason: o.closeReason ?? "" } : null,
    itemCost: out && text(out.costPrice),
    can: {
      editQuantity: draft, refresh: draft && !!active && changed, complete: draft || partDone, discard: draft, close: partDone,
      cancel: manager && (partDone || o.status === "COMPLETED") && totals.count === 1,
      cancelRun: manager && totals.count > 1,
    },
  };
  if (canSeeCosts(role)) return view;
  return {
    ...view, componentCost: null, estimatedCost: null, costExcludes: [], itemCost: null,
    lines: view.lines.map((l) => ({ ...l, unitCost: null, lineCost: null })),
    runs: view.runs.map((r) => ({ ...r, cost: null, costPerPiece: null })),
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
      ...byStatus(f.status),
      ...(f.q ? { OR: [{ number: containsText(f.q) }, { outputItemName: containsText(f.q) }] } : {}),
    };
    const [total, rows] = await Promise.all([
      client.productionOrder.count({ where }),
      client.productionOrder.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (f.page - 1) * PRODUCTION_PAGE_SIZE, take: PRODUCTION_PAGE_SIZE }),
    ]);
    const sums = await client.productionRun.groupBy({
      by: ["orderId"], where: { orderId: { in: rows.map((o) => o.id) }, status: "ACTIVE" }, _sum: { goodQuantity: true, rejectedQuantity: true },
    });
    const made = new Map(sums.map((x) => [x.orderId, x._sum]));
    return {
      total, page: f.page, pageSize: PRODUCTION_PAGE_SIZE,
      items: rows.map((o) => ({
        madeQuantity: text(made.get(o.id)?.goodQuantity ?? new Decimal(0)), rejectedQuantity: text(made.get(o.id)?.rejectedQuantity ?? new Decimal(0)),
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
      if (!lock) {
        // The preview also says which parts are short, so a new order can show it before saving.
        const onHand = await onHandOf(tx, co, unique(lines.map((l) => l.itemId)));
        const shown = lines.map((l) => {
          if (l.role === "PRODUCE") return l;
          const have = onHand.get(l.itemId) ?? new Decimal(0);
          return { ...l, onHand: text(have), shortBy: text(Decimal.max(new Decimal(l.quantity).minus(have), 0)) };
        });
        return { id: null, lines: shown, replayed: false };
      }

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
    // Part done: what the rest of the order needs.
    let need = cur.lines;
    if (cur.status === "PART_DONE") {
      const [runs, posted] = await Promise.all([client.productionRun.findMany({ where: { orderId: cur.id } }), postedBy(client, cur.id)]);
      const t = totalsOf(runs);
      const items = await loadItems(client, ctx.companyId, unique(cur.lines.map((l) => l.itemId)));
      need = runNeeds(cur, items, usedByLine(posted, activeNos(runs)), cur.quantity.plus(t.rejected), cur.quantity.minus(t.good));
    }
    const lines = stockLines(need, onHand);
    const items = await loadItems(client, ctx.companyId, unique(cur.lines.map((l) => l.itemId)));
    return { ok: shortOf(lines).length === 0, lines, shortages: shortOf(lines), costExcludes: canSeeCosts(role) ? costLines(need, items).excludes : [] };
  });
}

// ---------- Orders: runs ----------

const activeNos = (runs: { status: string; runNo: number }[]) => new Set(runs.filter((r) => r.status === "ACTIVE").map((r) => r.runNo));

/**
 * The order's lines for one run. Each part: what the recipe needs for every piece made so far
 * (good and rejected, this run included) minus what earlier runs took, so parts that don't divide
 * evenly never drift. Whole-number units round that running total up. The output line is the good pieces.
 */
function runNeeds(
  cur: OrderRow, items: Map<string, ItemRow>, used: ReturnType<typeof usedByLine>, piecesAfter: Decimal, good: Decimal
): OrderRow["lines"] {
  return cur.lines.map((l) => {
    if (l.role === "PRODUCE") return { ...l, quantity: good };
    let total = scaleQuantity(l.recipeQuantity as Decimal, piecesAfter, cur.recipeOutputQuantity);
    if (items.get(l.itemId)?.wholeNumbers) total = total.ceil();
    if (total.gt(MAX_SCALED)) throw new ProductionRefusal(refuse.tooLarge(l.itemName, "quantity"));
    return { ...l, quantity: Decimal.max(total.minus(used.get(l.lineNo)?.quantity ?? 0), 0) };
  });
}

type RunIn = { good: Decimal | null; rejected: Decimal; date: string; note: string; requestKey: string | null; dryRun: boolean };

/** Makes one run of a draft or part-done order, locked by the caller. good null: all that is left. */
async function makeRun(tx: StockTx, ctx: Ctx, cur: OrderRow, v: RunIn) {
  const co = ctx.companyId;
  const lock = !v.dryRun;
  const first = cur.status === "DRAFT";
  // Held FOR SHARE to commit, as createOrder does: the recipe can't be archived between this check and the posting.
  // Only the first run needs it: after that the order keeps the recipe it started with.
  if (first) {
    const [recipe] = await tx.$queryRaw<{ isActive: boolean }[]>`
      SELECT "isActive" FROM "Recipe" WHERE id = ${cur.recipeId} AND "companyId" = ${co} ${lock ? Prisma.sql`FOR SHARE` : Prisma.empty}`;
    if (!recipe?.isActive) throw new ProductionRefusal(refuse.recipeInactive(cur.outputItemName));
  }

  const prior = await tx.productionRun.findMany({ where: { orderId: cur.id } });
  const before = totalsOf(prior);
  const left = cur.quantity.minus(before.good);
  const good = v.good ?? left;
  if (good.gt(left)) throw new ProductionRefusal(refuse.tooManyPieces(text(left)));
  const runNo = Math.max(0, ...prior.map((r) => r.runNo)) + 1;

  const ids = unique(cur.lines.map((l) => l.itemId));
  if (lock) await lockItems(tx, co, ids);
  const items = await loadItems(tx, co, ids);
  const used = usedByLine(first ? [] : await postedBy(tx, cur.id), activeNos(prior));
  const made = before.good.plus(good);
  const rejected = before.rejected.plus(v.rejected);
  const need = runNeeds(cur, items, used, made.plus(rejected), good);
  for (const l of cur.lines) {
    const it = items.get(l.itemId);
    const field = `lines.${l.lineNo - 1}.quantity`;
    if (!it) throw new ProductionRefusal(refuse.itemNotFound(field));
    if (!it.isActive) throw new ProductionRefusal(refuse.archived(it.name, field));
    if (!it.tracksStock) throw new ProductionRefusal(refuse.notTracked(it.name, field));
    if (it.wholeNumbers && l.role === "PRODUCE" && !(good.isInteger() && v.rejected.isInteger())) {
      throw new ProductionRefusal(refuse.whole(it.unitName, it.name, good.isInteger() ? "rejected" : "good"));
    }
  }
  const check = stockLines(need, await onHandOf(tx, co, ids));
  const short = shortOf(check);
  if (short.length) throw insufficient(short);

  // Costs, frozen now: parts at their cost price today, the good pieces carry the whole run (rejects included).
  const { costs, componentCost, excludes } = costLines(need, items);
  const perPiece = good.isZero() ? null : round4(componentCost.div(good));
  const itemCost = (await tx.item.findFirst({ where: { id: cur.outputItemId }, select: { costPrice: true } }))!.costPrice;
  const newCost = perPiece && !excludes.length ? round2(componentCost.div(good)) : null;
  const newItemCost = newCost && !newCost.isZero() ? newCost : null; // otherwise the item keeps its cost
  const preview: RunPreview = {
    good: text(good), rejected: text(v.rejected), madeAfter: text(made), rejectedAfter: text(rejected),
    costPerPiece: perPiece && text(perPiece), itemCost: text(itemCost), newItemCost: newItemCost && text(newItemCost),
  };
  if (v.dryRun) return { replayed: false, lines: check, costExcludes: excludes, run: preview };

  const note = `Production of ${text(good)} ${cur.outputUnitName} of ${cur.outputItemName}${v.rejected.isZero() ? "" : ` (${text(v.rejected)} rejected)`}`;
  const posting = need.map((l, i) => ({ l, cost: costs[i] })).filter(({ l }) => !l.quantity.isZero());
  const moves: MovementLine[] = posting.map(({ l, cost }) => ({
    itemId: l.itemId, quantity: l.role === "PRODUCE" ? l.quantity : l.quantity.neg(),
    type: l.role === "PRODUCE" ? "PRODUCTION_IN" : "PRODUCTION_OUT", refType: REF.PRODUCTION, refId: cur.id,
    idempotencyKey: keys.stock(cur.id, l.lineNo, runNo), note,
    // a part with no cost price makes the total partial, so the output movement gets no cost rather than a wrong one
    unitCost: l.role === "PRODUCE" ? (excludes.length ? null : perPiece) : cost.unitCost,
  }));
  await postMovements(tx, ctx, moves, {}).catch((e) => {
    throw e instanceof StockRefusal ? ledgerRefusal(e, posting[e.index].l.lineNo) : e;
  });

  await tx.productionRun.create({
    data: {
      companyId: co, orderId: cur.id, runNo, goodQuantity: good, rejectedQuantity: v.rejected, materialCost: componentCost,
      date: new Date(`${v.date}T00:00:00Z`), note: v.note || null, requestKey: v.requestKey ?? `PRODUCTION_COMPLETE:${cur.id}:${runNo}`,
      createdById: ctx.userId, ...sourceOf(ctx),
    },
  });

  const total = before.cost.plus(componentCost);
  await writeLineCosts(tx, co, cur, usedByLine(await postedBy(tx, cur.id), activeNos([...prior, { status: "ACTIVE", runNo }])), made, total);

  // The number at the first run, last of all the locks: its row lock lasts to commit, so numbers have no gaps.
  const now = new Date();
  let number = cur.number;
  if (!number) {
    const period = financialYear(now);
    number = formatNumber("PRD", period, await takeNumber(tx, co, "PRODUCTION", period));
  }
  const status = made.gte(cur.quantity) ? "COMPLETED" : "PART_DONE";
  await tx.productionOrder.updateMany({
    where: { id: cur.id },
    data: { status, number, componentCost: total, version: { increment: 1 }, ...(status === "COMPLETED" ? { completedAt: now, completedById: ctx.userId } : {}) },
  });
  if (newItemCost && !newItemCost.equals(itemCost)) {
    await tx.item.updateMany({ where: { id: cur.outputItemId }, data: { costPrice: newItemCost } });
    await writeAudit(tx, {
      companyId: co, userId: ctx.userId, entity: "Item", entityId: cur.outputItemId, action: "UPDATE",
      oldValue: { costPrice: text(itemCost) }, newValue: { costPrice: text(newItemCost), reason: `cost price from ${number}` },
    });
  }
  await writeAudit(tx, {
    companyId: co, userId: ctx.userId, entity: "ProductionOrder", entityId: cur.id, action: "COMPLETE",
    oldValue: { status: cur.status },
    newValue: {
      status, number, componentCost: text(total), quantity: text(cur.quantity), run: runNo, good: text(good), rejected: text(v.rejected),
      lines: check.map((l) => ({ itemId: l.itemId, role: l.role, quantity: l.needed })),
    },
  });
  return { replayed: false, lines: check, costExcludes: excludes, run: preview };
}

/** The order lines keep what the active runs used and cost. */
async function writeLineCosts(tx: StockTx, co: string, cur: OrderRow, used: ReturnType<typeof usedByLine>, made: Decimal, total: Decimal) {
  const rows = cur.lines.map((l) => {
    if (l.role === "PRODUCE") return { n: l.lineNo, uc: made.isZero() ? null : text(round4(total.div(made))), lc: text(total) };
    const u = used.get(l.lineNo);
    return { n: l.lineNo, uc: u ? text(u.unitCost) : null, lc: u ? text(u.cost) : "0" };
  });
  await tx.$executeRaw`
    UPDATE "ProductionOrderLine" l SET "unitCost" = c.uc, "lineCost" = c.lc
    FROM unnest(${rows.map((r) => r.n)}::int[], ${rows.map((r) => r.uc)}::numeric[], ${rows.map((r) => r.lc)}::numeric[]) AS c(n, uc, lc)
    WHERE l."orderId" = ${cur.id} AND l."companyId" = ${co} AND l."lineNo" = c.n`;
}

const noRun = { lines: [] as StockCheckLine[], costExcludes: [] as string[], run: null };

const runResult = async (client: Db, role: Role, id: string, done: { replayed: boolean; lines: StockCheckLine[]; costExcludes: string[]; run: RunPreview | null }): Promise<CompleteResult> => ({
  order: await orderView(client, role, id), lines: done.lines, replayed: done.replayed,
  costExcludes: canSeeCosts(role) ? done.costExcludes : [],
  run: done.run && !canSeeCosts(role) ? { ...done.run, costPerPiece: null, itemCost: null, newItemCost: null } : done.run,
});

/**
 * Makes everything that is left of a draft or part-done order, none rejected, in one transaction.
 * A shortage refuses the whole run, naming every short item. Completing a completed order returns
 * it unchanged (replayed). With dryRun it checks only.
 */
export async function completeOrder(ctx: Ctx, input: unknown): Promise<ProductionResult<CompleteResult>> {
  const p = completeInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id, dryRun } = p.data;
  return run(ctx, "order.complete", async (ctx, client, role) => {
    const work = async (tx: StockTx) => {
      const cur = await lockOrder(tx, ctx.companyId, id, !dryRun);
      if (cur.status === "COMPLETED") return { replayed: true, ...noRun };
      if (cur.status === "CANCELLED") throw new ProductionRefusal(refuse.notDraft());
      if (cur.version !== p.data.version) throw new ProductionRefusal(refuse.stale("order"));
      return makeRun(tx, ctx, cur, { good: null, rejected: new Decimal(0), date: todayIst(), note: "", requestKey: null, dryRun });
    };
    const done = dryRun ? await work(client) : await client.$transaction(work);
    return runResult(client, role, id, done);
  });
}

/**
 * "Finish some": one run of good and rejected pieces. Both use parts; only good pieces reach stock.
 * The same requestId returns the run already made. With dryRun it checks and previews the cost.
 */
export async function finishRun(ctx: Ctx, input: unknown): Promise<ProductionResult<CompleteResult>> {
  const p = finishRunInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  const good = new Decimal(v.good);
  const rejected = new Decimal(v.rejected);
  return run(ctx, "order.complete", async (ctx, client, role) => {
    const work = async (tx: StockTx) => {
      const cur = await lockOrder(tx, ctx.companyId, v.id, !v.dryRun);
      const requestKey = keys.run(v.requestId);
      const done = v.dryRun ? null : await tx.productionRun.findFirst({ where: { requestKey } });
      if (done) {
        if (done.orderId !== v.id || !done.goodQuantity.equals(good) || !done.rejectedQuantity.equals(rejected)) throw new ProductionRefusal(refuse.keyReused());
        return { replayed: true, ...noRun };
      }
      if (cur.status !== "DRAFT" && cur.status !== "PART_DONE") throw new ProductionRefusal(refuse.notDraft());
      if (cur.version !== v.version) throw new ProductionRefusal(refuse.stale("order"));
      const date = v.date ?? todayIst();
      if (date > todayIst()) throw new ProductionRefusal(refuse.futureDate());
      return makeRun(tx, ctx, cur, { good, rejected, date, note: v.note, requestKey, dryRun: v.dryRun });
    };
    const done = v.dryRun ? await work(client) : await client.$transaction(work);
    return runResult(client, role, v.id, done);
  });
}

/** "Close order": ends a part-done order short, with a reason. Stock doesn't change. */
export async function closeOrder(ctx: Ctx, input: unknown): Promise<ProductionResult<{ order: OrderView; replayed: boolean }>> {
  const p = closeOrderInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "order.complete", async (ctx, client, role) => {
    const co = ctx.companyId;
    const replayed = await client.$transaction(async (tx) => {
      const cur = await lockOrder(tx, co, v.id, true);
      if (cur.status === "COMPLETED" && cur.closedAt) return true;
      if (cur.status !== "PART_DONE") throw new ProductionRefusal(refuse.notPartDone());
      if (cur.version !== v.version) throw new ProductionRefusal(refuse.stale("order"));
      const t = totalsOf(await tx.productionRun.findMany({ where: { orderId: cur.id } }));
      const now = new Date();
      await tx.productionOrder.updateMany({
        where: { id: cur.id },
        data: { status: "COMPLETED", completedAt: now, completedById: ctx.userId, closedAt: now, closedById: ctx.userId, closeReason: v.reason, version: { increment: 1 } },
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "ProductionOrder", entityId: cur.id, action: "UPDATE",
        oldValue: { status: "PART_DONE" }, newValue: { status: "COMPLETED", closeReason: v.reason, made: text(t.good), quantity: text(cur.quantity) },
      });
      return false;
    });
    return { order: await orderView(client, role, v.id), replayed };
  });
}

// ---------- Orders: cancelling ----------

/**
 * Takes back the last active run: its parts return and its good pieces leave stock, at the same
 * costs. The order goes back to Part done, or becomes Cancelled when no run is left. Refused with
 * OUTPUT_IN_USE, changing nothing, when some of what the run made has been used or sold.
 */
async function takeBack(tx: StockTx, ctx: Ctx, cur: OrderRow, runs: Prisma.ProductionRunGetPayload<object>[], runNo: number, reason: string, dryRun: boolean) {
  const co = ctx.companyId;
  const target = runs.find((r) => r.runNo === runNo)!;
  const rest = runs.filter((r) => r.status === "ACTIVE" && r.runNo !== runNo);

  // What the run posted is what comes back, whatever the items are like now.
  const posted = await postedBy(tx, cur.id);
  const back = cur.lines.flatMap((l) => {
    const m = posted.find((x) => x.idempotencyKey === keys.stock(cur.id, l.lineNo, runNo));
    return m ? [{ l, m }] : [];
  });
  const output = back.find(({ l }) => l.role === "PRODUCE")?.m.quantity ?? new Decimal(0);
  if (!output.equals(target.goodQuantity)) throw new Error(`Order ${cur.number} run ${runNo} made ${target.goodQuantity} but its stock lines say ${output}; not cancelled.`);
  const ids = unique(back.map(({ m }) => m.itemId));
  if (!dryRun) await lockItems(tx, co, ids);
  const check = stockLines(back.map(({ l, m }) => ({ ...l, quantity: m.quantity.abs() })), await onHandOf(tx, co, ids), true);
  back.forEach(({ l, m }, i) => {
    if (m.quantity.isPositive() && new Decimal(check[i].shortBy).gt(0)) {
      throw new ProductionRefusal(refuse.outputInUse(l.itemName, check[i].onHand, text(m.quantity), l.unitName, rest.length ? "run" : "order"));
    }
  });
  const moves: MovementLine[] = back.map(({ l, m }) => ({
    itemId: m.itemId, quantity: m.quantity.neg(), type: m.quantity.isPositive() ? "PRODUCTION_OUT" : "PRODUCTION_IN",
    refType: REF.PRODUCTION_CANCEL, refId: cur.id, idempotencyKey: keys.stockBack(cur.id, l.lineNo, runNo),
    note: `Cancelled production ${cur.number}${runNo > 1 ? ` run ${runNo}` : ""}`, unitCost: m.unitCost,
  }));
  await postMovements(tx, ctx, moves, { dryRun, reversing: true }).catch((e) => {
    throw e instanceof StockRefusal ? ledgerRefusal(e, back[e.index].l.lineNo) : e;
  });
  if (dryRun) return { replayed: false, lines: check };

  const now = new Date();
  await tx.productionRun.updateMany({ where: { id: target.id }, data: { status: "CANCELLED", cancelledAt: now, cancelledById: ctx.userId, cancelReason: reason } });
  const status = rest.length ? "PART_DONE" : "CANCELLED";
  if (rest.length) {
    const t = totalsOf(rest);
    await writeLineCosts(tx, co, cur, usedByLine(posted, activeNos(rest)), t.good, t.cost);
    await tx.productionOrder.updateMany({
      where: { id: cur.id },
      data: { status, componentCost: t.cost, completedAt: null, completedById: null, closedAt: null, closedById: null, closeReason: null, version: { increment: 1 } },
    });
  } else {
    // A cancelled order keeps showing what it did.
    await tx.productionOrder.updateMany({
      where: { id: cur.id },
      data: { status, cancelledAt: now, cancelledById: ctx.userId, cancelReason: reason, version: { increment: 1 } },
    });
  }
  await writeAudit(tx, {
    companyId: co, userId: ctx.userId, entity: "ProductionOrder", entityId: cur.id, action: "CANCEL",
    oldValue: { status: cur.status, number: cur.number }, newValue: { status, reason, run: runNo },
  });
  return { replayed: false, lines: check };
}

/** Cancels an order that has one run left (owner/admin). With several, the last run is cancelled first. */
export async function cancelOrder(ctx: Ctx, input: unknown): Promise<ProductionResult<CancelResult>> {
  const p = cancelInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id, dryRun, reason } = p.data;
  return run(ctx, "order.cancel", async (ctx, client, role) => {
    const work = async (tx: StockTx) => {
      const cur = await lockOrder(tx, ctx.companyId, id, !dryRun);
      if (cur.status === "CANCELLED" && cur.number) return { replayed: true, lines: [] as StockCheckLine[] };
      if (cur.status !== "COMPLETED" && cur.status !== "PART_DONE") throw new ProductionRefusal(refuse.notCompleted());
      if (cur.version !== p.data.version) throw new ProductionRefusal(refuse.stale("order"));
      const runs = await tx.productionRun.findMany({ where: { orderId: cur.id } });
      const [only, ...more] = [...activeNos(runs)];
      if (more.length) throw new ProductionRefusal(refuse.notLastRun());
      return takeBack(tx, ctx, cur, runs, only, reason, dryRun);
    };
    const done = dryRun ? await work(client) : await client.$transaction(work);
    return { order: await orderView(client, role, id), lines: done.lines, replayed: done.replayed };
  });
}

/** Cancels the last active run of an order (owner/admin). With dryRun it checks only. */
export async function cancelRun(ctx: Ctx, input: unknown): Promise<ProductionResult<CancelResult>> {
  const p = cancelRunInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id, runNo, dryRun, reason } = p.data;
  return run(ctx, "order.cancel", async (ctx, client, role) => {
    const work = async (tx: StockTx) => {
      const cur = await lockOrder(tx, ctx.companyId, id, !dryRun);
      const runs = await tx.productionRun.findMany({ where: { orderId: cur.id } });
      const target = runs.find((r) => r.runNo === runNo);
      if (!target) throw new ProductionRefusal(refuse.runNotFound());
      if (target.status === "CANCELLED") return { replayed: true, lines: [] as StockCheckLine[] };
      if (cur.version !== p.data.version) throw new ProductionRefusal(refuse.stale("order"));
      if (Math.max(...activeNos(runs)) !== runNo) throw new ProductionRefusal(refuse.notLastRun());
      return takeBack(tx, ctx, cur, runs, runNo, reason, dryRun);
    };
    const done = dryRun ? await work(client) : await client.$transaction(work);
    return { order: await orderView(client, role, id), lines: done.lines, replayed: done.replayed };
  });
}
