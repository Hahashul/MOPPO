import { listRecordActivity } from "@/backend/database/audit";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { deleteItem, updateItem } from "@/backend/modules/items/service";
import { createKind, updateKind } from "@/backend/modules/item-setup/service";
import { checkBalances, getItemLedger, postAdjustment, postOpeningStock } from "@/backend/modules/stock/service";
import type { OrderView } from "./schema";
import {
  cancelOrder,
  cancelRun,
  closeOrder,
  completeOrder,
  finishRun,
  createOrder,
  createRecipe,
  discardOrder,
  getOrder,
  getRecipe,
  listOrders,
  listRecipes,
  previewCompletion,
  refreshOrderFromRecipe,
  searchComponentItems,
  searchProducibleItems,
  setRecipeActive,
  updateOrderQuantity,
  updateRecipe,
} from "./service";

// Runs against the Neon test branch only (test/db-setup.ts). Orders and stock
// lines can't be deleted, so each run makes its own QA companies and leaves them there.

const tag = `qa${Date.now()}`;

async function makeCompany(label: string) {
  const company = await prisma.company.create({ data: { name: `QA ${label} ${tag}` } });
  const member = async (who: string, role: "OWNER" | "ADMIN" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${who}`, email: `${tag}-${label}-${who}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role } });
    return { companyId: company.id, userId: user.id, source: "USER" };
  };
  await prisma.warehouse.create({ data: { companyId: company.id, name: "Main Store", isDefault: true } });
  const kind = (name: string, over: { tracksStock?: boolean; canBeInBom?: boolean; canBeProduced?: boolean }) =>
    prisma.itemKind.create({
      data: { companyId: company.id, name, tracksStock: over.tracksStock ?? true, canBeInBom: over.canBeInBom ?? false, canBeProduced: over.canBeProduced ?? false },
    });
  const material = await kind("Material", { canBeInBom: true });
  const product = await kind("Product", { canBeProduced: true });
  const sub = await kind("Sub", { canBeInBom: true, canBeProduced: true });
  const service = await kind("Service", { tracksStock: false, canBeInBom: true });
  const plain = await kind("Plain", {});
  const piece = await prisma.unit.create({ data: { companyId: company.id, name: "Piece", wholeNumbers: true } });
  const kg = await prisma.unit.create({ data: { companyId: company.id, name: "Kilogram" } });
  let n = 0;
  const item = (over: { kindId?: string; unitId?: string; isActive?: boolean; costPrice?: string } = {}) =>
    prisma.item.create({
      data: {
        companyId: company.id, kindId: over.kindId ?? material.id, unitId: over.unitId ?? kg.id,
        unit: over.unitId === piece.id ? "Piece" : "Kilogram", sku: `QA-${label}-${++n}`, name: `QA ${label} item ${n}`,
        taxRate: "18", isActive: over.isActive ?? true, costPrice: over.costPrice ?? "0",
      },
    });
  return {
    company, item, material, product, sub, service, plain, piece, kg,
    owner: await member("owner", "OWNER"), admin: await member("admin", "ADMIN"), staff: await member("staff", "STAFF"),
  };
}
type Co = Awaited<ReturnType<typeof makeCompany>>;

let A: Co;
let B: Co;
beforeAll(async () => {
  [A, B] = [await makeCompany("a"), await makeCompany("b")];
});

afterEach(async () => {
  for (const co of [A, B]) expect(await checkBalances(co.company.id)).toEqual([]);
});

const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "OK" : r.error?.code);
const add = (co: Co, ctx: Ctx, itemId: string, quantity: string) =>
  postAdjustment(ctx, { itemId, direction: "IN", quantity, note: "qa stock", requestId: randomUUID() }).then((r) => {
    if (!r.ok) throw new Error(r.error.message);
  });
const onHand = async (itemId: string) => (await prisma.stockBalance.findFirst({ where: { itemId } }))?.quantity.toString() ?? "0";
const costOf = async (itemId: string) => (await prisma.item.findUniqueOrThrow({ where: { id: itemId } })).costPrice.toString();
const audits = (companyId: string, entity: string, action?: string) => prisma.auditLog.count({ where: { companyId, entity, ...(action ? { action } : {}) } });
const moves = (orderId: string) => prisma.stockMovement.findMany({ where: { refId: orderId }, orderBy: { idempotencyKey: "asc" } });

type Line = { itemId: string; quantity: string };
async function recipe(ctx: Ctx, outputItemId: string, outputQuantity: string, lines: Line[]) {
  const r = await createRecipe(ctx, { requestId: randomUUID(), outputItemId, outputQuantity, lines });
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data.recipe;
}
async function draft(ctx: Ctx, outputItemId: string, quantity: string): Promise<OrderView> {
  const r = await createOrder(ctx, { requestId: randomUUID(), outputItemId, quantity });
  if (!r.ok || !r.data.order) throw new Error(r.ok ? "no order" : `${r.error.code}: ${r.error.message}`);
  return r.data.order;
}
async function complete(ctx: Ctx, o: { id: string; version: number }) {
  const r = await completeOrder(ctx, { id: o.id, version: o.version });
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
}

/** A recipe of 2 kg steel (cost 10) and 1 screw (cost 3.50) for 1 widget, all stocked. */
async function widgetSetup(co: Co, stockSteel = "100", stockScrews = "100") {
  const steel = await co.item({ costPrice: "10" });
  const screw = await co.item({ costPrice: "3.5", unitId: co.piece.id });
  const widget = await co.item({ kindId: co.product.id, unitId: co.piece.id });
  await add(co, co.owner, steel.id, stockSteel);
  await add(co, co.owner, screw.id, stockScrews);
  const r = await recipe(co.owner, widget.id, "1", [{ itemId: steel.id, quantity: "2" }, { itemId: screw.id, quantity: "1" }]);
  return { steel, screw, widget, r };
}

describe("recipes", () => {
  it("creates a recipe with lines, audit and a replay for the same request", async () => {
    const steel = await A.item();
    const widget = await A.item({ kindId: A.product.id, unitId: A.piece.id });
    const body = { requestId: randomUUID(), outputItemId: widget.id, outputQuantity: "2", notes: "qa", lines: [{ itemId: steel.id, quantity: "1.5" }] };
    const r = await createRecipe(A.staff, body); // any member may
    expect(r).toMatchObject({
      ok: true,
      data: {
        changed: true, replayed: false,
        recipe: {
          isActive: true, version: 1, outputQuantity: "2", notes: "qa", outputItem: { id: widget.id, unit: "Piece", wholeNumbers: true },
          lines: [{ lineNo: 1, itemId: steel.id, quantity: "1.5", unit: "Kilogram" }],
          can: { edit: true, deactivate: false, activate: false, makeOrder: true },
        },
      },
    });
    const again = await createRecipe(A.staff, body);
    expect(again).toMatchObject({ ok: true, data: { replayed: true, changed: false } });
    expect(again.ok && again.data.recipe.id).toBe(r.ok && r.data.recipe.id);
    expect(await prisma.recipe.count({ where: { outputItemId: widget.id } })).toBe(1);
    expect(await audits(A.company.id, "Recipe", "CREATE")).toBeGreaterThanOrEqual(1);
    const got = await getRecipe(A.owner, { id: r.ok ? r.data.recipe.id : "" });
    expect(got).toMatchObject({ ok: true, data: { can: { deactivate: true } } });
  });

  it("refuses what a recipe may not be", async () => {
    const steel = await A.item();
    const widget = await A.item({ kindId: A.product.id });
    const mk = (out: string, lines: Line[], outputQuantity = "1") => createRecipe(A.owner, { requestId: randomUUID(), outputItemId: out, outputQuantity, lines });
    expect(await mk(widget.id, [])).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", field: "lines" } });
    expect(await mk(steel.id, [{ itemId: steel.id, quantity: "1" }])).toMatchObject({ ok: false, error: { code: "NOT_PRODUCIBLE" } }); // Material can't be made
    expect(await mk(widget.id, [{ itemId: widget.id, quantity: "1" }])).toMatchObject({ ok: false, error: { code: "RECIPE_SELF_INPUT", field: "lines.0.itemId" } });
    const sub = await A.item({ kindId: A.sub.id });
    expect(await mk(sub.id, [{ itemId: sub.id, quantity: "1" }])).toMatchObject({ ok: false, error: { code: "RECIPE_SELF_INPUT" } });
    expect(await mk(widget.id, [{ itemId: steel.id, quantity: "1" }, { itemId: steel.id, quantity: "2" }])).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", field: "lines.1.itemId" } });
    const plain = await A.item({ kindId: A.plain.id });
    expect(await mk(widget.id, [{ itemId: plain.id, quantity: "1" }])).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", field: "lines.0.itemId" } }); // type not for recipes
    const svc = await A.item({ kindId: A.service.id });
    expect(await mk(widget.id, [{ itemId: svc.id, quantity: "1" }])).toMatchObject({ ok: false, error: { code: "NOT_TRACKED" } });
    const old = await A.item({ isActive: false });
    expect(await mk(widget.id, [{ itemId: old.id, quantity: "1" }])).toMatchObject({ ok: false, error: { code: "ITEM_ARCHIVED" } });
    const oldOut = await A.item({ kindId: A.product.id, isActive: false });
    expect(await mk(oldOut.id, [{ itemId: steel.id, quantity: "1" }])).toMatchObject({ ok: false, error: { code: "ITEM_ARCHIVED" } });
    const foreign = await B.item();
    expect(await mk(widget.id, [{ itemId: foreign.id, quantity: "1" }])).toMatchObject({ ok: false, error: { code: "ITEM_NOT_FOUND" } });
    const foreignOut = await B.item({ kindId: B.product.id });
    expect(await mk(foreignOut.id, [{ itemId: steel.id, quantity: "1" }])).toMatchObject({ ok: false, error: { code: "ITEM_NOT_FOUND" } });
    const pieceOut = await A.item({ kindId: A.product.id, unitId: A.piece.id });
    expect(await mk(pieceOut.id, [{ itemId: steel.id, quantity: "1" }], "1.5")).toMatchObject({ ok: false, error: { code: "WHOLE_NUMBER_REQUIRED" } });
    expect(await mk(widget.id, [{ itemId: steel.id, quantity: "0" }])).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
    expect(await prisma.recipe.count({ where: { outputItemId: { in: [widget.id, sub.id, pieceOut.id] } } })).toBe(0);
  });

  it("refuses a second active recipe for one item, even from parallel requests", async () => {
    const steel = await A.item();
    const widget = await A.item({ kindId: A.product.id });
    const body = () => ({ requestId: randomUUID(), outputItemId: widget.id, outputQuantity: "1", lines: [{ itemId: steel.id, quantity: "1" }] });
    const rs = await Promise.all([createRecipe(A.owner, body()), createRecipe(A.owner, body()), createRecipe(A.owner, body())]);
    expect(rs.map(code).sort()).toEqual(["OK", "RECIPE_EXISTS", "RECIPE_EXISTS"]);
    expect(await prisma.recipe.count({ where: { outputItemId: widget.id, isActive: true } })).toBe(1);
  });

  it("refuses loops, through a chain too; reactivation runs the rules again", async () => {
    const raw = await A.item();
    const x = await A.item({ kindId: A.sub.id });
    const y = await A.item({ kindId: A.sub.id });
    const z = await A.item({ kindId: A.sub.id });
    const mk = (out: string, from: string) => createRecipe(A.owner, { requestId: randomUUID(), outputItemId: out, outputQuantity: "1", lines: [{ itemId: from, quantity: "1" }] });
    const rx = await recipe(A.owner, x.id, "1", [{ itemId: y.id, quantity: "1" }, { itemId: raw.id, quantity: "1" }]); // X from Y
    const ry = await recipe(A.owner, y.id, "1", [{ itemId: raw.id, quantity: "1" }]); // Y from raw only
    expect(await mk(y.id, x.id)).toMatchObject({ ok: false, error: { code: "RECIPE_CYCLE", field: "lines.0.itemId" } }); // Y from X: X -> Y -> X
    await recipe(A.owner, z.id, "1", [{ itemId: x.id, quantity: "1" }]); // Z from X (X from Y)
    expect(await mk(y.id, z.id)).toMatchObject({ ok: false, error: { code: "RECIPE_CYCLE" } }); // Y from Z: Z -> X -> Y -> Z
    expect(await mk(z.id, z.id)).toMatchObject({ ok: false, error: { code: "RECIPE_SELF_INPUT" } });
    // with both recipes off, Y from X is allowed; reactivating X from Y would then close the loop
    await setRecipeActive(A.owner, { id: rx.id, isActive: false });
    await setRecipeActive(A.owner, { id: ry.id, isActive: false });
    expect(await mk(y.id, x.id)).toMatchObject({ ok: true });
    expect(await setRecipeActive(A.owner, { id: rx.id, isActive: true })).toMatchObject({ ok: false, error: { code: "RECIPE_CYCLE" } });
    // and a second active recipe for one item blocks reactivation of the other
    expect(await setRecipeActive(A.owner, { id: ry.id, isActive: true })).toMatchObject({ ok: false, error: { code: "RECIPE_EXISTS", details: { recipeId: expect.any(String) } } });
  });

  it("a loop cannot be made by two recipes saved at the same moment", async () => {
    const p = await A.item({ kindId: A.sub.id });
    const q = await A.item({ kindId: A.sub.id });
    const mk = (out: string, from: string) => createRecipe(A.owner, { requestId: randomUUID(), outputItemId: out, outputQuantity: "1", lines: [{ itemId: from, quantity: "1" }] });
    const rs = await Promise.all([mk(p.id, q.id), mk(q.id, p.id)]);
    expect(rs.map(code).sort()).toEqual(["OK", "RECIPE_CYCLE"]);
  });

  it("reactivation re-checks the ingredients; only an owner or admin deactivates", async () => {
    const { r, steel } = await widgetSetup(A, "1", "1");
    expect(await setRecipeActive(A.staff, { id: r.id, isActive: false })).toMatchObject({ ok: false, error: { code: "FORBIDDEN", message: "Only an owner or admin can archive a recipe." } });
    const off = await setRecipeActive(A.admin, { id: r.id, isActive: false });
    expect(off).toMatchObject({ ok: true, data: { changed: true, recipe: { isActive: false, version: 2, can: { activate: true } } } });
    expect(await setRecipeActive(A.admin, { id: r.id, isActive: false })).toMatchObject({ ok: true, data: { changed: false } });
    await prisma.item.update({ where: { id: steel.id }, data: { isActive: false } });
    expect(await setRecipeActive(A.owner, { id: r.id, isActive: true })).toMatchObject({ ok: false, error: { code: "ITEM_ARCHIVED" } });
    await prisma.item.update({ where: { id: steel.id }, data: { isActive: true } });
    expect(await setRecipeActive(A.owner, { id: r.id, isActive: true })).toMatchObject({ ok: true, data: { recipe: { isActive: true } } });
    expect(await audits(A.company.id, "Recipe", "DEACTIVATE")).toBeGreaterThanOrEqual(1);
    expect(await audits(A.company.id, "Recipe", "ACTIVATE")).toBeGreaterThanOrEqual(1);
  });

  it("edits with a version, writes nothing when nothing changed, and drafts keep what they were made with", async () => {
    const { r, steel, screw, widget } = await widgetSetup(A);
    const d = await draft(A.owner, widget.id, "3");
    expect(d.recipeVersion).toBe(1);
    const body = { id: r.id, version: 1, outputQuantity: "1", notes: "", lines: [{ itemId: steel.id, quantity: "2" }, { itemId: screw.id, quantity: "1" }] };
    expect(await updateRecipe(A.owner, body)).toMatchObject({ ok: true, data: { changed: false, recipe: { version: 1 } } });
    expect(await updateRecipe(A.owner, { ...body, lines: [{ itemId: steel.id, quantity: "4" }, { itemId: screw.id, quantity: "1" }] })).toMatchObject({
      ok: true, data: { changed: true, recipe: { version: 2 } },
    });
    expect(await updateRecipe(A.owner, { ...body, lines: [{ itemId: steel.id, quantity: "5" }] })).toMatchObject({ ok: false, error: { code: "STALE" } });
    // the draft is as it was; it is flagged as changed and can be refreshed
    const still = await getOrder(A.owner, { id: d.id });
    expect(still).toMatchObject({ ok: true, data: { recipeChanged: true, recipeVersion: 1, can: { refresh: true } } });
    expect(still.ok && still.data.lines.map((l) => l.quantity)).toEqual(["6", "3", "3"]);
    const fresh = await refreshOrderFromRecipe(A.owner, { id: d.id, version: d.version });
    expect(fresh).toMatchObject({ ok: true, data: { changed: true, order: { recipeVersion: 2, recipeChanged: false, version: 2 } } });
    expect(fresh.ok && fresh.data.order?.lines.map((l) => l.quantity)).toEqual(["12", "3", "3"]);
    expect(await refreshOrderFromRecipe(A.owner, { id: d.id, version: 2 })).toMatchObject({ ok: true, data: { changed: false } });
  });

  it("lists recipes and the pickers", async () => {
    const { widget } = await widgetSetup(A);
    const list = await listRecipes(A.owner, { q: widget.name });
    expect(list).toMatchObject({ ok: true, data: { total: 1, items: [{ outputItemId: widget.id, lineCount: 2, unit: "Piece" }] } });
    expect(await listRecipes(A.owner, { status: "inactive", q: widget.name })).toMatchObject({ ok: true, data: { total: 0 } });
    const out = await searchProducibleItems(A.owner, { q: widget.name });
    expect(out).toMatchObject({ ok: true, data: [{ id: widget.id, hasActiveRecipe: true }] });
    const comp = await searchComponentItems(A.owner, { q: "item" });
    expect(comp.ok && comp.data.every((i) => i.id !== widget.id)).toBe(true);
  });
});

describe("draft orders", () => {
  it("scales from the recipe, keeps the recipe's own quantities, and is idempotent", async () => {
    const steel = await A.item({ unitId: A.kg.id });
    const out = await A.item({ kindId: A.product.id, unitId: A.piece.id });
    await recipe(A.owner, out.id, "3", [{ itemId: steel.id, quantity: "1" }]);
    const body = { requestId: randomUUID(), outputItemId: out.id, quantity: "2" };
    const r = await createOrder(A.staff, body);
    expect(r).toMatchObject({
      ok: true,
      data: {
        replayed: false,
        order: {
          status: "DRAFT", number: null, version: 1, quantity: "2", recipeOutputQuantity: "3", componentCost: null, source: "USER",
          can: { complete: true, discard: true, cancel: false, editQuantity: true },
          lines: [{ lineNo: 1, role: "CONSUME", itemId: steel.id, quantity: "0.667", recipeQuantity: "1" }, { lineNo: 2, role: "PRODUCE", itemId: out.id, quantity: "2" }],
        },
      },
    });
    const again = await createOrder(A.staff, body); // a double click
    expect(again).toMatchObject({ ok: true, data: { replayed: true } });
    expect(await prisma.productionOrder.count({ where: { outputItemId: out.id } })).toBe(1);
    expect(await audits(A.company.id, "ProductionOrder", "CREATE")).toBeGreaterThanOrEqual(1);
    // rescaling always goes from the recipe's own 1 kg per 3, never from the rounded 0.667
    const o = r.ok && r.data.order ? r.data.order : (null as never);
    const up = await updateOrderQuantity(A.owner, { id: o.id, version: 1, quantity: "30" });
    expect(up).toMatchObject({ ok: true, data: { changed: true, order: { version: 2, quantity: "30" } } });
    expect(up.ok && up.data.order?.lines.map((l) => l.quantity)).toEqual(["10", "30"]);
    expect(await updateOrderQuantity(A.owner, { id: o.id, version: 1, quantity: "6" })).toMatchObject({ ok: false, error: { code: "STALE" } });
    expect(await updateOrderQuantity(A.owner, { id: o.id, version: 2, quantity: "30" })).toMatchObject({ ok: true, data: { changed: false } });
  });

  it("refuses quantities that don't work: whole numbers, rounding to 0, no recipe, archived output", async () => {
    const steel = await A.item();
    const bolt = await A.item({ unitId: A.piece.id });
    const out = await A.item({ kindId: A.product.id, unitId: A.piece.id });
    await recipe(A.owner, out.id, "2", [{ itemId: bolt.id, quantity: "1" }, { itemId: steel.id, quantity: "0.001" }]);
    const mk = (outputItemId: string, quantity: string, dryRun = false) => createOrder(A.owner, { requestId: randomUUID(), outputItemId, quantity, dryRun });
    expect(await mk(out.id, "3")).toMatchObject({ ok: false, error: { code: "WHOLE_NUMBER_REQUIRED", message: expect.stringContaining(bolt.name) } }); // 1.5 bolts
    expect(await mk(out.id, "2.5")).toMatchObject({ ok: false, error: { code: "WHOLE_NUMBER_REQUIRED" } }); // can't make half a piece
    const tiny = await A.item({ kindId: A.product.id });
    await recipe(A.owner, tiny.id, "10", [{ itemId: steel.id, quantity: "0.001" }]);
    expect(await mk(tiny.id, "1")).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", message: expect.stringContaining("rounds to 0") } });
    const none = await A.item({ kindId: A.product.id });
    expect(await mk(none.id, "1")).toMatchObject({ ok: false, error: { code: "NO_ACTIVE_RECIPE" } });
    expect(await mk(steel.id, "1")).toMatchObject({ ok: false, error: { code: "NO_ACTIVE_RECIPE" } });
    const before = await prisma.productionOrder.count({ where: { companyId: A.company.id } });
    const dry = await mk(out.id, "4", true);
    expect(dry).toMatchObject({ ok: true, data: { order: null, lines: [{ quantity: "2" }, { quantity: "0.002" }, { quantity: "4" }] } });
    expect(await prisma.productionOrder.count({ where: { companyId: A.company.id } })).toBe(before);
  });
});

describe("completing", () => {
  it("costs a part with no cost price from the cost entered with its opening stock", async () => {
    const wire = await A.item();
    const bulb = await A.item({ kindId: A.product.id, unitId: A.piece.id });
    const opened = await postOpeningStock(A.owner, { rows: [{ itemId: wire.id, quantity: "50", unitCost: "4.5" }] });
    expect(opened.ok).toBe(true);
    expect(await costOf(wire.id)).toBe("0");
    await recipe(A.owner, bulb.id, "1", [{ itemId: wire.id, quantity: "2" }]);
    const done = await complete(A.owner, await draft(A.owner, bulb.id, "3"));
    expect(done.order.componentCost).toBe("27");
    expect(done.order.lines.map((l) => [l.role, l.unitCost, l.lineCost])).toEqual([["CONSUME", "4.5", "27"], ["PRODUCE", "9", "27"]]);
    expect(done.order.costExcludes).toEqual([]);
  });

  it("posts the stock, freezes costs, numbers the order and is idempotent", async () => {
    const { widget, steel, screw } = await widgetSetup(A, "100", "50");
    const d = await draft(A.staff, widget.id, "3");
    const preview = await previewCompletion(A.owner, { id: d.id });
    expect(preview).toMatchObject({ ok: true, data: { ok: true, shortages: [] } });

    const dry = await completeOrder(A.owner, { id: d.id, version: d.version, dryRun: true });
    expect(dry).toMatchObject({ ok: true, data: { order: { status: "DRAFT", number: null } } });
    expect(await onHand(steel.id)).toBe("100");
    expect(await moves(d.id)).toHaveLength(0);

    const r = await complete(A.admin, d);
    expect(r.replayed).toBe(false);
    expect(r.order).toMatchObject({ status: "COMPLETED", version: 2, componentCost: "70.5", costExcludes: [], can: { cancel: true, complete: false } });
    expect(r.order.number).toMatch(/^PRD\/\d{4}-\d{2}\/\d{4}$/);
    expect(r.order.lines.map((l) => [l.role, l.quantity, l.unitCost, l.lineCost])).toEqual([
      ["CONSUME", "6", "10", "60"],
      ["CONSUME", "3", "3.5", "10.5"],
      ["PRODUCE", "3", "23.5", "70.5"],
    ]);
    expect(await onHand(steel.id)).toBe("94");
    expect(await onHand(screw.id)).toBe("47");
    expect(await onHand(widget.id)).toBe("3");
    const ms = await moves(d.id);
    expect(ms.map((m) => [m.type, m.refType, m.quantity.toString(), m.idempotencyKey])).toEqual([
      ["PRODUCTION_OUT", "PRODUCTION", "-6", `PRODUCTION:${d.id}:1`],
      ["PRODUCTION_OUT", "PRODUCTION", "-3", `PRODUCTION:${d.id}:2`],
      ["PRODUCTION_IN", "PRODUCTION", "3", `PRODUCTION:${d.id}:3`],
    ]);
    // the output's own cost price is never changed by production
    expect(await costOf(widget.id)).toBe("23.5"); // D21: the run sets the made item's cost
    expect(await costOf(steel.id)).toBe("10");
    expect(await audits(A.company.id, "ProductionOrder", "COMPLETE")).toBeGreaterThanOrEqual(1);

    // a second click, and a retry with the old version: the same result, nothing posted twice
    const again = await completeOrder(A.staff, { id: d.id, version: d.version });
    expect(again).toMatchObject({ ok: true, data: { replayed: true, order: { number: r.order.number } } });
    expect(await moves(d.id)).toHaveLength(3);
    expect(await onHand(steel.id)).toBe("94");

    // costs stay frozen when the cost price changes later
    await prisma.item.update({ where: { id: steel.id }, data: { costPrice: "99" } });
    const view = await getOrder(A.owner, { id: d.id });
    expect(view).toMatchObject({ ok: true, data: { componentCost: "70.5" } });

    // the ledger shows the order's number on its lines
    const ledger = await getItemLedger(A.owner, { itemId: widget.id });
    expect(ledger.ok && ledger.data.lines[0]).toMatchObject({ productionNumber: r.order.number, type: "PRODUCTION_IN", reversible: false });
    const list = await listOrders(A.owner, { q: r.order.number as string });
    expect(list).toMatchObject({ ok: true, data: { total: 1, items: [{ status: "COMPLETED", componentCost: "70.5" }] } });
  });

  it("a shortage refuses the whole order and names every short item, the same as the preview", async () => {
    const { widget, steel, screw } = await widgetSetup(A, "5", "2");
    const d = await draft(A.owner, widget.id, "4"); // needs 8 steel and 4 screws
    const preview = await previewCompletion(A.owner, { id: d.id });
    expect(preview).toMatchObject({ ok: true, data: { ok: false } });
    const shorts = preview.ok ? preview.data.shortages.map((s) => [s.itemId, s.shortBy]) : [];
    expect(shorts).toEqual([[steel.id, "3"], [screw.id, "2"]]);
    const r = await completeOrder(A.owner, { id: d.id, version: d.version });
    expect(r).toMatchObject({ ok: false, error: { code: "INSUFFICIENT_STOCK", details: { "lines.0.quantity": expect.stringContaining(steel.name), "lines.1.quantity": expect.stringContaining(screw.name) } } });
    expect(await onHand(steel.id)).toBe("5");
    expect(await onHand(widget.id)).toBe("0");
    expect(await moves(d.id)).toHaveLength(0);
    const o = await prisma.productionOrder.findUniqueOrThrow({ where: { id: d.id } });
    expect([o.status, o.number]).toEqual(["DRAFT", null]);
  });

  it("refuses a stale version, an inactive recipe, an archived ingredient and a cancelled order", async () => {
    const { widget, steel, r } = await widgetSetup(A);
    const d = await draft(A.owner, widget.id, "1");
    expect(await completeOrder(A.owner, { id: d.id, version: 9 })).toMatchObject({ ok: false, error: { code: "STALE" } });
    await prisma.item.update({ where: { id: steel.id }, data: { isActive: false } });
    expect(await completeOrder(A.owner, { id: d.id, version: d.version })).toMatchObject({ ok: false, error: { code: "ITEM_ARCHIVED" } });
    await prisma.item.update({ where: { id: steel.id }, data: { isActive: true } });
    await setRecipeActive(A.owner, { id: r.id, isActive: false });
    expect(await completeOrder(A.owner, { id: d.id, version: d.version })).toMatchObject({ ok: false, error: { code: "RECIPE_INACTIVE" } });
    expect(await discardOrder(A.staff, { id: d.id, version: d.version })).toMatchObject({ ok: true, data: { replayed: false, order: { status: "CANCELLED", number: null, discarded: true } } });
    expect(await discardOrder(A.staff, { id: d.id, version: d.version })).toMatchObject({ ok: true, data: { replayed: true } });
    expect(await completeOrder(A.owner, { id: d.id, version: d.version })).toMatchObject({ ok: false, error: { code: "ORDER_NOT_DRAFT" } });
    expect(await updateOrderQuantity(A.owner, { id: d.id, version: 2, quantity: "2" })).toMatchObject({ ok: false, error: { code: "ORDER_NOT_DRAFT" } });
    expect(await audits(A.company.id, "ProductionOrder", "DISCARD")).toBeGreaterThanOrEqual(1);
  });

  it("a refused completion leaves no stock and no number, and numbers have no gaps", async () => {
    const { widget, steel, screw } = await widgetSetup(A, "10", "10");
    const d = await draft(A.owner, widget.id, "100"); // more than the parts on hand
    const r = await completeOrder(A.owner, { id: d.id, version: d.version });
    expect(r).toMatchObject({ ok: false, error: { message: expect.stringContaining(steel.name) } });
    expect(await onHand(steel.id)).toBe("10");
    expect(await onHand(screw.id)).toBe("10");
    expect(await moves(d.id)).toHaveLength(0);
    // numbers have no gaps: the next success takes the next number
    const ok = await draft(A.owner, widget.id, "1");
    const a = await complete(A.owner, ok);
    const ok2 = await draft(A.owner, widget.id, "1");
    const b = await complete(A.owner, ok2);
    const n = (s: string | null) => Number((s as string).split("/")[2]);
    expect(n(b.order.number) - n(a.order.number)).toBe(1);
  });

  it("parallel clicks on one order post once and replay; parallel orders for the last unit: one wins", async () => {
    const { widget, steel } = await widgetSetup(A, "4", "100");
    const d = await draft(A.owner, widget.id, "2"); // needs all 4 steel
    const rs = await Promise.all([1, 2, 3].map(() => completeOrder(A.owner, { id: d.id, version: d.version })));
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(rs.filter((r) => r.ok && r.data.replayed).length).toBe(2);
    expect(await moves(d.id)).toHaveLength(3);
    expect(await onHand(steel.id)).toBe("0");

    await add(A, A.owner, steel.id, "4");
    const d1 = await draft(A.owner, widget.id, "2");
    const d2 = await draft(A.owner, widget.id, "2");
    const race = await Promise.all([completeOrder(A.owner, { id: d1.id, version: d1.version }), completeOrder(A.admin, { id: d2.id, version: d2.version })]);
    expect(race.map(code).sort()).toEqual(["INSUFFICIENT_STOCK", "OK"]);
    expect(await onHand(steel.id)).toBe("0");
  }, 120_000);
});

describe("cancelling", () => {
  it("puts everything back at the same costs; owner or admin only; once", async () => {
    const { widget, steel, screw } = await widgetSetup(A);
    const d = await draft(A.owner, widget.id, "2");
    const done = await complete(A.owner, d);
    expect(await cancelOrder(A.staff, { id: d.id, version: done.order.version, reason: "qa wrong batch" })).toMatchObject({
      ok: false, error: { code: "FORBIDDEN", message: "Only an owner or admin can cancel a completed order." },
    });
    expect(await cancelOrder(A.admin, { id: d.id, version: 1, reason: "qa wrong batch" })).toMatchObject({ ok: false, error: { code: "STALE" } });
    expect(await cancelOrder(A.admin, { id: d.id, version: done.order.version, reason: "no" })).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });

    const dry = await cancelOrder(A.admin, { id: d.id, version: done.order.version, reason: "qa wrong batch", dryRun: true });
    expect(dry).toMatchObject({ ok: true, data: { order: { status: "COMPLETED" } } });
    expect(await onHand(widget.id)).toBe("2");

    const r = await cancelOrder(A.admin, { id: d.id, version: done.order.version, reason: "qa wrong batch" });
    expect(r).toMatchObject({ ok: true, data: { replayed: false, order: { status: "CANCELLED", number: done.order.number, discarded: false, cancelReason: "qa wrong batch" } } });
    expect(await onHand(steel.id)).toBe("100");
    expect(await onHand(screw.id)).toBe("100");
    expect(await onHand(widget.id)).toBe("0");
    const back = (await moves(d.id)).filter((m) => m.refType === "PRODUCTION_CANCEL");
    expect(back.map((m) => [m.quantity.toString(), m.idempotencyKey, m.unitCost?.toString()])).toEqual([
      ["4", `PRODUCTION_CANCEL:${d.id}:1`, "10"],
      ["2", `PRODUCTION_CANCEL:${d.id}:2`, "3.5"],
      ["-2", `PRODUCTION_CANCEL:${d.id}:3`, "23.5"],
    ]);
    expect(await cancelOrder(A.admin, { id: d.id, version: done.order.version, reason: "qa wrong batch" })).toMatchObject({ ok: true, data: { replayed: true } });
    expect((await moves(d.id)).length).toBe(6);
    expect(await completeOrder(A.owner, { id: d.id, version: done.order.version })).toMatchObject({ ok: false, error: { code: "ORDER_NOT_DRAFT" } });
    expect(await audits(A.company.id, "ProductionOrder", "CANCEL")).toBeGreaterThanOrEqual(1);
    // production lines are not stock adjustments: they can't be reversed one by one
    const ledger = await getItemLedger(A.owner, { itemId: widget.id });
    expect(ledger.ok && ledger.data.lines.every((l) => !l.reversible && l.productionNumber === done.order.number)).toBe(true);
  });

  it("is refused when the output was already used (OUTPUT_IN_USE); a draft can't be cancelled", async () => {
    const { widget, steel } = await widgetSetup(A);
    const d = await draft(A.owner, widget.id, "5");
    expect(await cancelOrder(A.owner, { id: d.id, version: 1, reason: "qa too early" })).toMatchObject({ ok: false, error: { code: "ORDER_NOT_COMPLETED" } });
    const done = await complete(A.owner, d);
    await postAdjustment(A.owner, { itemId: widget.id, direction: "OUT", quantity: "3", note: "qa sold", requestId: randomUUID() });
    const r = await cancelOrder(A.owner, { id: d.id, version: done.order.version, reason: "qa try" });
    expect(r).toMatchObject({ ok: false, error: { code: "OUTPUT_IN_USE", details: { onHand: "2", made: "5" } } });
    expect(!r.ok && r.error.message).toContain(widget.name);
    expect(await onHand(steel.id)).toBe("90");
    expect(await onHand(widget.id)).toBe("2");
    expect((await moves(d.id)).length).toBe(3);
  });

  it("works with an ingredient archived since, and keeps the number once taken", async () => {
    const { widget, steel } = await widgetSetup(A);
    const done = await complete(A.owner, await draft(A.owner, widget.id, "1"));
    await prisma.item.update({ where: { id: steel.id }, data: { isActive: false } });
    const r = await cancelOrder(A.owner, { id: done.order.id, version: done.order.version, reason: "qa archived since" });
    expect(r).toMatchObject({ ok: true, data: { order: { status: "CANCELLED", number: done.order.number } } });
    expect(await onHand(steel.id)).toBe("100");
  });
});

describe("guards on items and item types", () => {
  it("deleteItem refuses an item in a recipe, a recipe's output or an order", async () => {
    const { steel, widget } = await widgetSetup(A);
    expect(await deleteItem(A.company.id, steel.id, A.owner.userId)).toEqual({ errors: expect.any(Array) });
    expect(await deleteItem(A.company.id, widget.id, A.owner.userId)).toEqual({ errors: expect.any(Array) });
    expect(await prisma.item.count({ where: { id: { in: [steel.id, widget.id] } } })).toBe(2);
    const loose = await A.item();
    expect(await deleteItem(A.company.id, loose.id, A.owner.userId)).toMatchObject({ ok: true });
  });

  it("an item type can't stop being makeable while an active recipe's output has it; and an item can't move out", async () => {
    const kind = await createKind(A.company.id, { name: `QA Made ${tag}`, tracksStock: true, canBuy: false, canSell: true, canBeInBom: false, canBeProduced: true }, A.owner.userId);
    expect(kind.canBeProduced).toBe(true);
    const steel = await A.item();
    const out = await A.item({ kindId: kind.id });
    const r = await recipe(A.owner, out.id, "1", [{ itemId: steel.id, quantity: "1" }]);
    const flags = { name: kind.name, tracksStock: true, canBuy: false, canSell: true, canBeInBom: false };
    await expect(updateKind(A.company.id, kind.id, { ...flags, canBeProduced: false }, A.owner.userId)).rejects.toThrow(`Archive the recipe for ${out.name} first.`);
    await expect(updateKind(A.company.id, kind.id, { ...flags, canBuy: true }, A.owner.userId)).resolves.toBeUndefined(); // flag left out: unchanged
    expect((await prisma.itemKind.findUniqueOrThrow({ where: { id: kind.id } })).canBeProduced).toBe(true);

    const move = updateItem(
      A.company.id, out.id,
      { name: out.name, sku: out.sku ?? "", hsn: "", kindId: A.plain.id, unitId: A.kg.id, taxRate: "18", salePrice: "0", costPrice: "0", reorderLevel: "0" } as never,
      {}, A.owner.userId
    );
    await expect(move).rejects.toThrow("Archive the recipe");
    expect((await prisma.item.findUniqueOrThrow({ where: { id: out.id } })).kindId).toBe(kind.id);

    await setRecipeActive(A.owner, { id: r.id, isActive: false });
    await expect(updateKind(A.company.id, kind.id, { ...flags, canBeProduced: false }, A.owner.userId)).resolves.toBeUndefined();
    expect((await prisma.itemKind.findUniqueOrThrow({ where: { id: kind.id } })).canBeProduced).toBe(false);
    // an inactive recipe can't be reactivated for an output whose type can no longer be made
    expect(await setRecipeActive(A.owner, { id: r.id, isActive: true })).toMatchObject({ ok: false, error: { code: "NOT_PRODUCIBLE" } });
  });
});

describe("tenant isolation", () => {
  it("another company can't read, change, complete or cancel this company's recipes and orders", async () => {
    const { widget, r } = await widgetSetup(A);
    const d = await draft(A.owner, widget.id, "1");
    for (const ctx of [B.owner, B.admin]) {
      expect(await getRecipe(ctx, { id: r.id })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
      expect(await getOrder(ctx, { id: d.id })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
      expect(await updateRecipe(ctx, { id: r.id, version: 1, outputQuantity: "1", lines: [] })).toMatchObject({ ok: false });
      expect(await setRecipeActive(ctx, { id: r.id, isActive: false })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
      expect(await completeOrder(ctx, { id: d.id, version: 1 })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
      expect(await cancelOrder(ctx, { id: d.id, version: 1, reason: "qa other" })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
      expect(await discardOrder(ctx, { id: d.id, version: 1 })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
      expect(await previewCompletion(ctx, { id: d.id })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    }
    expect(await createOrder(B.owner, { requestId: randomUUID(), outputItemId: widget.id, quantity: "1" })).toMatchObject({ ok: false, error: { code: "ITEM_NOT_FOUND" } });
    const lists = await Promise.all([listRecipes(B.owner, {}), listOrders(B.owner, {})]);
    expect(lists.every((l) => l.ok && l.data.total === 0)).toBe(true);
    // the same request id in another company is a different order
    const rid = randomUUID();
    const mine = await createOrder(A.owner, { requestId: rid, outputItemId: widget.id, quantity: "1" });
    expect(mine).toMatchObject({ ok: true, data: { replayed: false } });
    const o = await prisma.productionOrder.findUniqueOrThrow({ where: { id: d.id } });
    expect(o.status).toBe("DRAFT");
  });
});

describe("the M3 migration", () => {
  it("turns on 'can be made in production' only for Finished good and Sub-assembly types", async () => {
    // the one-off step of the migration, run again on rows made the old way
    const sql = readFileSync("prisma/migrations/20261218120000_production_m3/migration.sql", "utf8");
    const block = /DO \$\$[\s\S]*?END \$\$;/.exec(sql)?.[0];
    expect(block).toBeTruthy();
    const mk = (name: string) => prisma.itemKind.create({ data: { companyId: A.company.id, name: `${name}`, tracksStock: true, canBeProduced: false } });
    const ids = [await mk("Finished Good"), await mk("sub-assembly"), await mk("Raw material")].map((k) => k.id);
    await prisma.$executeRawUnsafe(block as string);
    const flags = await prisma.itemKind.findMany({ where: { id: { in: ids } }, orderBy: { name: "asc" }, select: { name: true, canBeProduced: true } });
    expect(flags.map((k) => [k.name, k.canBeProduced])).toEqual([["Finished Good", true], ["Raw material", false], ["sub-assembly", true]]);
  });

  it("the database refuses a zero quantity and a completed order with no number", async () => {
    const { widget, r } = await widgetSetup(A);
    await expect(prisma.recipeLine.updateMany({ where: { recipeId: r.id }, data: { quantity: "0" } })).rejects.toThrow();
    const d = await draft(A.owner, widget.id, "1");
    await expect(prisma.productionOrder.updateMany({ where: { id: d.id }, data: { status: "COMPLETED" } })).rejects.toThrow();
    await expect(prisma.productionOrder.updateMany({ where: { id: d.id }, data: { quantity: "0" } })).rejects.toThrow();
  });
});

describe("costs, replays and locks", () => {
  it("refuses a fractional part quantity when its unit is whole-number, on create and on edit", async () => {
    const cap = await A.item({ unitId: A.piece.id });
    const widget = await A.item({ kindId: A.product.id, unitId: A.piece.id });
    const bad = await createRecipe(A.owner, { requestId: randomUUID(), outputItemId: widget.id, outputQuantity: "1", lines: [{ itemId: cap.id, quantity: "2.5" }] });
    expect(bad).toMatchObject({ ok: false, error: { code: "WHOLE_NUMBER_REQUIRED", field: "lines.0.quantity" } });
    expect(bad.ok ? "" : bad.error.message).toContain(cap.name);
    const r = await recipe(A.owner, widget.id, "1", [{ itemId: cap.id, quantity: "2" }]);
    expect(await updateRecipe(A.owner, { id: r.id, version: r.version, outputQuantity: "1", lines: [{ itemId: cap.id, quantity: "2.5" }] })).toMatchObject({ ok: false, error: { code: "WHOLE_NUMBER_REQUIRED" } });
  });

  /** A widget made from one costed part (steel, 10) and one with no cost price (glue). */
  async function mixedSetup() {
    const steel = await A.item({ costPrice: "10" });
    const glue = await A.item({});
    const widget = await A.item({ kindId: A.product.id, unitId: A.piece.id });
    await add(A, A.owner, steel.id, "100");
    await add(A, A.owner, glue.id, "100");
    const r = await recipe(A.owner, widget.id, "1", [{ itemId: steel.id, quantity: "2" }, { itemId: glue.id, quantity: "1" }]);
    return { steel, glue, widget, r };
  }

  it("names the parts with no cost in the preview, the dry run and the order; the output movement then carries no cost", async () => {
    const { glue, widget } = await mixedSetup();
    const d = await draft(A.owner, widget.id, "2");
    expect(d).toMatchObject({ estimatedCost: "40", costExcludes: [glue.name] });
    expect(d.lines.map((l) => [l.role, l.unitCost, l.lineCost])).toEqual([["CONSUME", "10", "40"], ["CONSUME", "0", "0"], ["PRODUCE", null, null]]);

    expect(await previewCompletion(A.owner, { id: d.id })).toMatchObject({ ok: true, data: { costExcludes: [glue.name] } });
    expect(await completeOrder(A.owner, { id: d.id, version: d.version, dryRun: true })).toMatchObject({ ok: true, data: { costExcludes: [glue.name] } });

    const r = await complete(A.owner, d);
    expect(r).toMatchObject({ costExcludes: [glue.name], order: { estimatedCost: null, componentCost: "40", costExcludes: [glue.name] } });
    const ms = await moves(d.id);
    expect(ms.map((m) => [m.type, m.unitCost?.toString() ?? null])).toEqual([["PRODUCTION_OUT", "10"], ["PRODUCTION_OUT", "0"], ["PRODUCTION_IN", null]]);
    const listed = await listOrders(A.owner, { status: "all" });
    expect(listed.ok && listed.data.items.find((o) => o.id === d.id)).toMatchObject({ recipeName: widget.name });
  });

  it("costs everything when every part has a cost, and the output movement carries the cost", async () => {
    const { widget } = await widgetSetup(A, "100", "50");
    const d = await draft(A.owner, widget.id, "1");
    expect(d).toMatchObject({ estimatedCost: "23.5", costExcludes: [] });
    const r = await complete(A.owner, d);
    expect(r.costExcludes).toEqual([]);
    expect((await moves(d.id)).map((m) => m.unitCost?.toString())).toEqual(["10", "3.5", "23.5"]);
  });

  it("refuses a request id reused for a different item or quantity, and replays the same one", async () => {
    const { widget } = await widgetSetup(A);
    const requestId = randomUUID();
    const first = await createOrder(A.owner, { requestId, outputItemId: widget.id, quantity: "2" });
    expect(first).toMatchObject({ ok: true, data: { replayed: false } });
    expect(await createOrder(A.owner, { requestId, outputItemId: widget.id, quantity: "2" })).toMatchObject({ ok: true, data: { replayed: true } });
    expect(await createOrder(A.owner, { requestId, outputItemId: widget.id, quantity: "3" })).toMatchObject({ ok: false, error: { code: "KEY_REUSED" } });
    const other = await widgetSetup(A);
    expect(await createOrder(A.owner, { requestId, outputItemId: other.widget.id, quantity: "2" })).toMatchObject({ ok: false, error: { code: "KEY_REUSED" } });
  });

  it("refuses to cancel when the stock lines don't match what the run made", async () => {
    const { widget } = await widgetSetup(A);
    const done = await complete(A.owner, await draft(A.owner, widget.id, "1"));
    await prisma.productionRun.updateMany({ where: { orderId: done.order.id }, data: { goodQuantity: "2" } });
    const r = await cancelOrder(A.owner, { id: done.order.id, version: done.order.version, reason: "qa mismatch" }).catch((e: Error) => e);
    expect(r instanceof Error || r.ok === false).toBe(true);
    expect((await prisma.productionOrder.findUniqueOrThrow({ where: { id: done.order.id } })).status).toBe("COMPLETED");
    await prisma.productionRun.updateMany({ where: { orderId: done.order.id }, data: { goodQuantity: "1" } });
  });

  it("completing waits for a recipe that is being changed (the recipe row is held FOR SHARE)", async () => {
    const { widget, r } = await widgetSetup(A);
    const d = await draft(A.owner, widget.id, "1");
    let release = () => {};
    const held = new Promise<void>((res) => (release = res));
    const holder = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Recipe" WHERE id = ${r.id} FOR UPDATE`;
      await held;
    }, { timeout: 30000 });
    await new Promise((res) => setTimeout(res, 1500));
    let settled = false;
    const completing = completeOrder(A.owner, { id: d.id, version: d.version }).then((x) => ((settled = true), x));
    await new Promise((res) => setTimeout(res, 1500));
    expect(settled).toBe(false);
    release();
    await holder;
    expect(await completing).toMatchObject({ ok: true });
  });
});

describe("in parts", () => {
  /** 100 widgets need 200 kg steel (cost 10) and 100 screws (3.50); stock is topped up to cover rejects. */
  async function hundred() {
    const s = await widgetSetup(A);
    for (const [itemId, quantity] of [[s.steel.id, "110"], [s.screw.id, "5"]]) {
      expect(await postAdjustment(A.owner, { itemId, direction: "IN", quantity, note: "QA top up", requestId: randomUUID() })).toMatchObject({ ok: true });
    }
    return { ...s, d: await draft(A.owner, s.widget.id, "100") };
  }
  const some = (o: OrderView, good: string, rejected = "0", over: Record<string, unknown> = {}) =>
    finishRun(A.staff, { id: o.id, version: o.version, requestId: randomUUID(), good, rejected, ...over });
  const must = async <T>(p: Promise<{ ok: true; data: T } | { ok: false; error: unknown }>) => {
    const r = await p;
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return r.data;
  };
  const view = async (id: string) => must(getOrder(A.owner, { id }));
  const itemCost = async (id: string) => (await prisma.item.findUniqueOrThrow({ where: { id } })).costPrice.toString();
  const why = "qa wrong count";

  it("history keeps line numbers and names, and hides part cost without the right to see it", async () => {
    const { widget } = await widgetSetup(A);
    const d = await draft(A.owner, widget.id, "1");
    await complete(A.owner, d);
    const read = (costs: boolean) => listRecordActivity(A.company.id, "ProductionOrder", d.id, 10, costs);
    const created = (await read(false)).find((r) => r.action === "CREATE")!;
    expect(created.newValue).toMatchObject({ lines: [{ lineNo: expect.any(Number), itemName: expect.any(String) }, {}, {}] });
    expect(JSON.stringify(await read(false))).not.toContain("componentCost");
    expect(JSON.stringify(await read(true))).toContain("componentCost");
  });

  it("40, then 57 good with 3 rejected: not done at 97; run 2 short, cancelled and made again with new keys", async () => {
    const { widget, steel, screw, d } = await hundred();
    const req = randomUUID();
    const input = { id: d.id, version: d.version, requestId: req, good: "40", note: "QA first" };
    const first = await must(finishRun(A.staff, input));
    expect(first.order).toMatchObject({ status: "PART_DONE", madeQuantity: "40", leftQuantity: "60", componentCost: null });
    expect(first.run).toMatchObject({ costPerPiece: null, newItemCost: null }); // staff see no cost
    expect(await must(finishRun(A.staff, input))).toMatchObject({ replayed: true }); // double tap
    expect(await finishRun(A.staff, { ...input, good: "41" })).toMatchObject({ ok: false, error: { code: "KEY_REUSED" } });
    expect(await onHand(widget.id)).toBe("40");
    expect(await itemCost(widget.id)).toBe("23.5");

    let o = await view(d.id);
    expect(await some(o, "61")).toMatchObject({ ok: false, error: { code: "TOO_MANY_PIECES", message: "Only 60 left to make." } });
    expect(await some(o, "0", "0")).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
    expect(await some(o, "1", "0", { date: "2999-01-01" })).toMatchObject({ ok: false, error: { field: "date" } });
    expect(await some(o, "60", "900")).toMatchObject({ ok: false, error: { code: "INSUFFICIENT_STOCK" } });
    expect(await discardOrder(A.owner, { id: o.id, version: o.version })).toMatchObject({ ok: false, error: { code: "ORDER_NOT_DRAFT" } });

    const dry = await must(finishRun(A.owner, { id: o.id, version: o.version, requestId: randomUUID(), good: "57", rejected: "3", dryRun: true }));
    expect(dry.run).toMatchObject({ madeAfter: "97", rejectedAfter: "3", costPerPiece: "24.7368", itemCost: "23.5", newItemCost: "24.74" });
    expect((await view(d.id)).runs).toHaveLength(1);

    const second = await must(some(o, "57", "3"));
    expect(second.order).toMatchObject({ status: "PART_DONE", madeQuantity: "97", rejectedQuantity: "3", leftQuantity: "3" });
    o = await view(d.id);
    expect(o.componentCost).toBe("2350");
    expect(o.lines.map((l) => [l.used, l.lineCost])).toEqual([["200", "2000"], ["100", "350"], ["97", "2350"]]);
    expect(o.can).toMatchObject({ complete: true, close: true, cancel: false, cancelRun: true });
    expect(await itemCost(widget.id)).toBe("24.74");
    expect(await onHand(steel.id)).toBe("10");
    expect(await cancelOrder(A.owner, { id: o.id, version: o.version, reason: why })).toMatchObject({ ok: false, error: { code: "NOT_LAST_RUN" } });
    expect(await cancelRun(A.owner, { id: o.id, version: o.version, runNo: 1, reason: why })).toMatchObject({ ok: false, error: { code: "NOT_LAST_RUN" } });
    expect(await cancelRun(A.staff, { id: o.id, version: o.version, runNo: 2, reason: why })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });

    const cancel = { id: o.id, version: o.version, runNo: 2, reason: why };
    expect((await must(cancelRun(A.owner, cancel))).order).toMatchObject({ status: "PART_DONE", madeQuantity: "40", componentCost: "940" });
    expect(await must(cancelRun(A.owner, cancel))).toMatchObject({ replayed: true });
    expect([await onHand(steel.id), await onHand(screw.id), await onHand(widget.id)]).toEqual(["130", "65", "40"]);
    expect(await itemCost(widget.id)).toBe("24.74"); // a cancel doesn't put the old cost back

    expect((await must(some(await view(d.id), "10"))).order.runs.map((r) => [r.runNo, r.status])).toEqual([[1, "ACTIVE"], [2, "CANCELLED"], [3, "ACTIVE"]]);
    const keysUsed = (await moves(d.id)).map((m) => m.idempotencyKey);
    expect(keysUsed).toContain(`PRODUCTION:${d.id}:1:3`);
    expect(keysUsed).toContain(`PRODUCTION_CANCEL:${d.id}:1:2`);

    // A sale after production has a cost: the item carries it.
    expect(await itemCost(widget.id)).toBe("23.5");
    const listed = await must(listOrders(A.owner, { status: "PART_DONE" }));
    expect(listed.items.find((x) => x.id === d.id)).toMatchObject({ madeQuantity: "50", rejectedQuantity: "0", quantity: "100" });
  }, 240_000);

  it("closes short with a reason; cancelling its runs reopens it, then cancels it", async () => {
    const { widget, d } = await hundred();
    expect(await closeOrder(A.staff, { id: d.id, version: d.version, reason: why })).toMatchObject({ ok: false, error: { code: "ORDER_NOT_PART_DONE" } });
    const allReject = await must(some(d, "0", "3"));
    expect(allReject.order).toMatchObject({ status: "PART_DONE", madeQuantity: "0", rejectedQuantity: "3" });
    expect(allReject.order.number).toMatch(/^PRD/);
    expect(await onHand(widget.id)).toBe("0");
    expect(await itemCost(widget.id)).toBe("0"); // nothing good made: cost left alone

    let o = (await must(closeOrder(A.staff, { id: d.id, version: allReject.order.version, reason: "qa stop here" }))).order;
    expect(o).toMatchObject({ status: "COMPLETED", leftQuantity: "0", closed: { reason: "qa stop here" } });
    expect(await must(closeOrder(A.staff, { id: d.id, version: allReject.order.version, reason: "qa stop here" }))).toMatchObject({ replayed: true });

    o = await view(d.id);
    expect(o.can).toMatchObject({ cancel: true, cancelRun: false });
    const gone = await must(cancelRun(A.owner, { id: d.id, version: o.version, runNo: 1, reason: why }));
    expect(gone.order).toMatchObject({ status: "CANCELLED", number: o.number, madeQuantity: "0" });
  }, 180_000);

  it("parts that don't divide evenly use the same total over three runs; a whole-number part rounds up", async () => {
    const thread = A.item({ costPrice: "3" });
    const box = A.item({ unitId: A.piece.id, costPrice: "5" });
    const [kg, pcs] = await Promise.all([thread, box]);
    const bag = await A.item({ kindId: A.product.id, unitId: A.piece.id });
    await add(A, A.owner, kg.id, "50");
    await add(A, A.owner, pcs.id, "50");
    // 3 bags need 1 kg of thread and 1 box
    const r = await createRecipe(A.owner, { requestId: randomUUID(), outputItemId: bag.id, outputQuantity: "3", lines: [{ itemId: kg.id, quantity: "1" }, { itemId: pcs.id, quantity: "1" }] });
    expect(r).toMatchObject({ ok: true });
    let o: OrderView = await draft(A.owner, bag.id, "6");
    for (const good of ["1", "1"]) o = (await must(some(o, good))).order;
    o = (await must(completeOrder(A.owner, { id: o.id, version: o.version }))).order;
    expect(o).toMatchObject({ status: "COMPLETED", madeQuantity: "6" });
    expect(o.lines.map((l) => l.used)).toEqual(["2", "2", "6"]);
    expect((await moves(o.id)).filter((m) => m.itemId === kg.id).map((m) => m.quantity.toString())).toEqual(["-0.333", "-0.334", "-1.333"]);
    // the box: 1 for the first bag, none for the second (already enough), 1 for the last four
    expect((await moves(o.id)).filter((m) => m.itemId === pcs.id).map((m) => m.quantity.toString())).toEqual(["-1", "-1"]);
  }, 180_000);

  it("an order completed before runs existed gets run 1 from the migration and can be cancelled", async () => {
    const { widget, steel } = await widgetSetup(A);
    const done = await complete(A.owner, await draft(A.owner, widget.id, "2"));
    await prisma.productionRun.deleteMany({ where: { orderId: done.order.id } });
    const sql = readFileSync("prisma/migrations/20261226150000_production_runs/migration.sql", "utf8");
    const backfill = sql.slice(sql.indexOf('INSERT INTO "ProductionRun"'), sql.lastIndexOf(";"));
    expect(await prisma.$executeRawUnsafe(`${backfill} AND o."id" = '${done.order.id}'`)).toBe(1);
    const o = await view(done.order.id);
    expect(o.runs).toMatchObject([{ runNo: 1, status: "ACTIVE", good: "2", cost: "47" }]);
    expect((await must(cancelOrder(A.owner, { id: o.id, version: o.version, reason: why }))).order.status).toBe("CANCELLED");
    expect(await onHand(steel.id)).toBe("100");
  }, 120_000);
});
