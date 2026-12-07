import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { db, prisma } from "@/backend/database/db";
import { renameUnit } from "@/backend/modules/item-setup/service";
import { getItem, listItems } from "@/backend/modules/items/service";
import type { Ctx } from "@/backend/lib/ctx";
import {
  checkBalances,
  getItemLedger,
  getOnHand,
  listStock,
  lockItems,
  postAdjustment,
  postMovements,
  postOpeningStock,
  rebuildBalances,
  reverseMovement,
} from "./service";

// Runs against the Neon test branch only (test/db-setup.ts). Stock lines can't
// be deleted, so each run makes its own QA companies and leaves them there.

const tag = `qa${Date.now()}`;

async function makeCompany(label: string) {
  const user = await prisma.user.create({
    data: { name: `QA ${label}`, email: `${tag}-${label}@moppo.test`, passwordHash: "x" },
  });
  const company = await prisma.company.create({ data: { name: `QA ${label} ${tag}` } });
  await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role: "OWNER" } });
  await prisma.warehouse.create({ data: { companyId: company.id, name: "Main Store", isDefault: true } });
  const tracked = await prisma.itemKind.create({ data: { companyId: company.id, name: "Component", tracksStock: true } });
  const service = await prisma.itemKind.create({ data: { companyId: company.id, name: "Service", tracksStock: false } });
  const piece = await prisma.unit.create({ data: { companyId: company.id, name: "Piece", wholeNumbers: true } });
  const kg = await prisma.unit.create({ data: { companyId: company.id, name: "Kilogram" } });
  let n = 0;
  const item = (over: { unitId?: string; kindId?: string; isActive?: boolean; reorderLevel?: string; costPrice?: string } = {}) =>
    prisma.item.create({
      data: {
        companyId: company.id,
        kindId: over.kindId ?? tracked.id,
        unitId: over.unitId ?? kg.id,
        unit: over.unitId === piece.id ? "Piece" : "Kilogram",
        sku: `QA-${label}-${++n}`,
        name: `QA ${label} item ${n}`,
        isActive: over.isActive ?? true,
        reorderLevel: over.reorderLevel ?? "0",
        costPrice: over.costPrice ?? "0",
      },
    });
  const ctx: Ctx = { companyId: company.id, userId: user.id, source: "USER" };
  return { company, user, ctx, item, piece, kg, service };
}

let A: Awaited<ReturnType<typeof makeCompany>>;
let B: Awaited<ReturnType<typeof makeCompany>>;

const adjust = (ctx: Ctx, itemId: string, direction: "IN" | "OUT", quantity: string, extra: object = {}) =>
  postAdjustment(ctx, { itemId, direction, quantity, note: "qa test", requestId: randomUUID(), ...extra });

const lineCount = (itemId: string) => prisma.stockMovement.count({ where: { itemId } });
const balanceOf = async (itemId: string) =>
  (await prisma.stockBalance.findFirst({ where: { itemId } }))?.quantity.toString() ?? "0";
const sumOf = async (itemId: string) =>
  (await prisma.stockMovement.aggregate({ where: { itemId }, _sum: { quantity: true } }))._sum.quantity?.toString() ?? "0";

beforeAll(async () => {
  A = await makeCompany("a");
  B = await makeCompany("b");
});

afterEach(async () => {
  // Every test ends with the stored balances matching the lines.
  expect(await checkBalances(A.company.id)).toEqual([]);
  expect(await checkBalances(B.company.id)).toEqual([]);
});

describe("adjustments", () => {
  it("on hand = sum of lines = balance row = Items onHand = stock list", async () => {
    const it1 = await A.item();
    expect((await adjust(A.ctx, it1.id, "IN", "10.5")).ok).toBe(true);
    expect((await adjust(A.ctx, it1.id, "OUT", "2.25")).ok).toBe(true);
    const r = await adjust(A.ctx, it1.id, "IN", "0.125");
    expect(r).toMatchObject({ ok: true, data: { onHandBefore: "8.25", onHandAfter: "8.375", unit: "Kilogram", replayed: false } });
    expect(await sumOf(it1.id)).toBe("8.375");
    expect(await balanceOf(it1.id)).toBe("8.375");
    expect((await getItem(A.company.id, it1.id))?.onHand).toBe("8.375");
    const items = await listItems(A.company.id, { q: it1.sku });
    expect(items.items[0].onHand).toBe("8.375");
    const list = await listStock(A.ctx, { q: it1.sku });
    expect(list.ok && list.data.rows[0].onHand).toBe("8.375");
    const onHand = await getOnHand(A.ctx, [it1.id, "missing"]);
    expect(onHand).toEqual({ ok: true, data: { [it1.id]: "8.375", missing: "0" } });
  });

  it("a retried requestId gives one line; reused with another quantity gives KEY_REUSED", async () => {
    const it1 = await A.item();
    const requestId = randomUUID();
    const first = await adjust(A.ctx, it1.id, "IN", "4", { requestId });
    const again = await adjust(A.ctx, it1.id, "IN", "4", { requestId });
    expect(first.ok && again.ok && again.data.replayed).toBe(true);
    expect(again.ok && first.ok && again.data.line.id).toBe(first.ok && first.data.line.id);
    expect(await lineCount(it1.id)).toBe(1);
    const reused = await adjust(A.ctx, it1.id, "IN", "5", { requestId });
    expect(reused).toMatchObject({ ok: false, error: { code: "KEY_REUSED" } });
    const otherItem = await A.item();
    expect(await adjust(A.ctx, otherItem.id, "IN", "4", { requestId })).toMatchObject({ ok: false, error: { code: "KEY_REUSED" } });
    expect(await lineCount(it1.id)).toBe(1);
  });

  it("a balance past the column's maximum is refused, in the preview and the save", async () => {
    const it1 = await A.item();
    await adjust(A.ctx, it1.id, "IN", "7.5");
    const tooLarge = {
      ok: false,
      error: { code: "INVALID_INPUT", field: "quantity", message: "Quantity is too large. On hand can't go above 99999999999.999 Kilogram." },
    };
    expect(await adjust(A.ctx, it1.id, "IN", "99999999999.999", { dryRun: true })).toEqual(tooLarge);
    expect(await adjust(A.ctx, it1.id, "IN", "99999999999.999")).toEqual(tooLarge);
    expect(await postOpeningStock(A.ctx, { rows: [{ itemId: (await A.item()).id, quantity: "99999999999.999" }] })).toMatchObject({ ok: true });
    expect(await balanceOf(it1.id)).toBe("7.5");
  });

  it("going below zero is refused with the numbers", async () => {
    const it1 = await A.item({ unitId: A.piece.id });
    await adjust(A.ctx, it1.id, "IN", "3");
    expect(await adjust(A.ctx, it1.id, "OUT", "5")).toEqual({
      ok: false,
      error: {
        code: "INSUFFICIENT_STOCK",
        message: "Only 3 Piece in stock. Remove 3 or fewer.",
        details: { onHand: "3", unit: "Piece", requested: "5" },
      },
    });
    expect(await balanceOf(it1.id)).toBe("3");
  });

  it("refuses decimals in a whole-number unit, archived items and items that don't track stock", async () => {
    const pc = await A.item({ unitId: A.piece.id });
    expect(await adjust(A.ctx, pc.id, "IN", "2.5")).toMatchObject({ ok: false, error: { code: "WHOLE_NUMBER_REQUIRED" } });
    expect((await adjust(A.ctx, pc.id, "IN", "2")).ok).toBe(true);
    const archived = await A.item({ isActive: false });
    expect(await adjust(A.ctx, archived.id, "IN", "1")).toMatchObject({ ok: false, error: { code: "ITEM_ARCHIVED" } });
    const svc = await A.item({ kindId: A.service.id });
    expect(await adjust(A.ctx, svc.id, "IN", "1")).toMatchObject({ ok: false, error: { code: "NOT_TRACKED" } });
    expect(await adjust(A.ctx, "nope", "IN", "1")).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await adjust(A.ctx, pc.id, "IN", "0x10")).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", field: "quantity" } });
    expect(await lineCount(archived.id)).toBe(0);
  });

  it("dryRun gives the same answer as the real write and writes nothing", async () => {
    const it1 = await A.item();
    await adjust(A.ctx, it1.id, "IN", "12");
    const requestId = randomUUID();
    const preview = await adjust(A.ctx, it1.id, "OUT", "5", { requestId, dryRun: true });
    expect(await lineCount(it1.id)).toBe(1);
    expect(await balanceOf(it1.id)).toBe("12");
    const real = await adjust(A.ctx, it1.id, "OUT", "5", { requestId });
    expect(preview.ok && real.ok).toBe(true);
    if (preview.ok && real.ok) {
      expect(preview.data).toMatchObject({ onHandBefore: "12", onHandAfter: "7", unit: "Kilogram" });
      expect({ ...preview.data, line: { ...preview.data.line, id: null, createdAt: null } }).toEqual({
        ...real.data,
        line: { ...real.data.line, id: null, createdAt: null },
      });
    }
    const noNote = await postAdjustment(A.ctx, { itemId: it1.id, direction: "OUT", quantity: "5", requestId: randomUUID(), dryRun: true });
    expect(noNote).toMatchObject({ ok: true, data: { onHandBefore: "7", onHandAfter: "2", line: { note: null } } });
    expect(await postAdjustment(A.ctx, { itemId: it1.id, direction: "OUT", quantity: "5", requestId: randomUUID() })).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT", field: "note" },
    });
    expect(await lineCount(it1.id)).toBe(2);
    const tooMuch = await adjust(A.ctx, it1.id, "OUT", "50", { dryRun: true });
    expect(tooMuch).toMatchObject({ ok: false, error: { code: "INSUFFICIENT_STOCK", details: { onHand: "7" } } });
  });

  it("stores source AGENT and agentId, with the person as createdById", async () => {
    const it1 = await A.item();
    const agent: Ctx = { ...A.ctx, source: "AGENT", agentId: "moppo" };
    const r = await adjust(agent, it1.id, "IN", "1");
    expect(r).toMatchObject({ ok: true, data: { line: { source: "AGENT", agentId: "moppo" } } });
    const line = await prisma.stockMovement.findFirst({ where: { itemId: it1.id } });
    expect(line).toMatchObject({ source: "AGENT", agentId: "moppo", createdById: A.user.id });
    await expect(adjust({ companyId: A.company.id, source: "AGENT", agentId: "moppo" } as unknown as Ctx, it1.id, "IN", "1")).rejects.toThrow();
  });

  it("two parallel removes of the last unit: one succeeds, one gets INSUFFICIENT_STOCK", async () => {
    const it1 = await A.item({ unitId: A.piece.id });
    await adjust(A.ctx, it1.id, "IN", "1");
    const results = await Promise.all([adjust(A.ctx, it1.id, "OUT", "1"), adjust(A.ctx, it1.id, "OUT", "1")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({
      ok: false,
      error: { code: "INSUFFICIENT_STOCK", message: `${it1.name} is out of stock.`, details: { onHand: "0", unit: "Piece", requested: "1" } },
    });
    expect(await balanceOf(it1.id)).toBe("0");
  });
});

describe("opening stock", () => {
  it("posted twice gives one line; another quantity gives OPENING_EXISTS", async () => {
    const it1 = await A.item({ costPrice: "12.5" });
    const first = await postOpeningStock(A.ctx, { rows: [{ itemId: it1.id, quantity: "20" }] });
    expect(first).toMatchObject({ ok: true, data: { rows: [{ onHandAfter: "20", line: { refType: "OPENING", note: "Opening stock", unitCost: "12.5" } }] } });
    const again = await postOpeningStock(A.ctx, { rows: [{ itemId: it1.id, quantity: "20" }] });
    expect(again).toMatchObject({ ok: true, data: { rows: [{ replayed: true }] } });
    expect(await lineCount(it1.id)).toBe(1);
    expect(await postOpeningStock(A.ctx, { rows: [{ itemId: it1.id, quantity: "21" }] })).toMatchObject({
      ok: false,
      error: { code: "OPENING_EXISTS", field: "0" },
    });
    const list = await listStock(A.ctx, { q: it1.sku, openingMissing: true });
    expect(list.ok && list.data.total).toBe(0);
  });

  it("saves all rows or none, naming every bad row", async () => {
    const good = await A.item();
    const pc = await A.item({ unitId: A.piece.id });
    const svc = await A.item({ kindId: A.service.id });
    const r = await postOpeningStock(A.ctx, {
      rows: [
        { itemId: good.id, quantity: "5", unitCost: "3.25" },
        { itemId: pc.id, quantity: "1.5" },
        { itemId: svc.id, quantity: "1" },
      ],
    });
    expect(r).toMatchObject({ ok: false, error: { code: "WHOLE_NUMBER_REQUIRED", field: "1" } });
    expect(!r.ok && Object.keys(r.error.details ?? {})).toEqual(["1", "2"]);
    expect(await lineCount(good.id)).toBe(0);
    const bad = await postOpeningStock(A.ctx, { rows: [{ itemId: good.id, quantity: "5" }, { itemId: pc.id, quantity: "-1" }] });
    expect(bad).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", field: "1", details: { "1": expect.any(String) } } });
    const ok = await postOpeningStock(A.ctx, { rows: [{ itemId: good.id, quantity: "5", unitCost: "3.25" }, { itemId: pc.id, quantity: "2" }] });
    expect(ok.ok && ok.data.rows.map((x) => x.onHandAfter)).toEqual(["5", "2"]);
  });
});

describe("reversals", () => {
  it("works once, gives the balance back, and can't reverse a reversal", async () => {
    const it1 = await A.item();
    await adjust(A.ctx, it1.id, "IN", "10");
    const out = await adjust(A.ctx, it1.id, "OUT", "4");
    const id = out.ok ? out.data.line.id! : "";
    const preview = await reverseMovement(A.ctx, { movementId: id, dryRun: true });
    expect(preview).toMatchObject({ ok: true, data: { onHandBefore: "6", onHandAfter: "10" } });
    const rev = await reverseMovement(A.ctx, { movementId: id });
    expect(rev).toMatchObject({ ok: true, data: { onHandAfter: "10", line: { refType: "REVERSAL", refId: id, quantity: "4" } } });
    expect(rev.ok && rev.data.line.note).toMatch(/^Reverses line of \d{1,2} \w{3} \d{4}$/);
    expect(await reverseMovement(A.ctx, { movementId: id })).toMatchObject({ ok: false, error: { code: "ALREADY_REVERSED" } });
    expect(await reverseMovement(A.ctx, { movementId: rev.ok ? rev.data.line.id! : "" })).toMatchObject({
      ok: false,
      error: { code: "NOT_REVERSIBLE" },
    });
  });

  it("is refused when it would take stock below zero", async () => {
    const it1 = await A.item();
    const open = await postOpeningStock(A.ctx, { rows: [{ itemId: it1.id, quantity: "10" }] });
    await adjust(A.ctx, it1.id, "OUT", "7");
    const id = open.ok ? open.data.rows[0].line.id! : "";
    expect(await reverseMovement(A.ctx, { movementId: id })).toMatchObject({
      ok: false,
      error: { code: "INSUFFICIENT_STOCK", details: { onHand: "3", requested: "10" } },
    });
  });
});

describe("tenancy", () => {
  it("company B can't post, list, preview, read or reverse company A's data", async () => {
    const it1 = await A.item();
    const r = await adjust(A.ctx, it1.id, "IN", "5");
    const lineId = r.ok ? r.data.line.id! : "";
    expect(await adjust(B.ctx, it1.id, "IN", "1")).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await adjust(B.ctx, it1.id, "OUT", "1", { dryRun: true })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await postOpeningStock(B.ctx, { rows: [{ itemId: it1.id, quantity: "1" }] })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await reverseMovement(B.ctx, { movementId: lineId })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await reverseMovement(B.ctx, { movementId: lineId, dryRun: true })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await getItemLedger(B.ctx, { itemId: it1.id })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    const list = await listStock(B.ctx, { q: it1.sku, status: "all" });
    expect(list.ok && list.data.total).toBe(0);
    expect(await getOnHand(B.ctx, [it1.id])).toEqual({ ok: true, data: { [it1.id]: "0" } });
    expect(await lineCount(it1.id)).toBe(1);
  });

  it("postMovements and lockItems refuse a database client scoped to another company", async () => {
    const it1 = await A.item();
    const line = {
      itemId: it1.id, quantity: new Prisma.Decimal("1"), type: "ADJUSTMENT" as const, refType: "ADJUST", refId: null,
      idempotencyKey: `ADJUST:${randomUUID()}:0`, note: "qa mixed",
    };
    const refused = "scoped to another company";
    const ofB = db(B.company.id);
    await expect(ofB.$transaction((tx) => postMovements(tx, A.ctx, [line]))).rejects.toThrow(refused);
    await expect(postMovements(ofB, A.ctx, [line], { dryRun: true })).rejects.toThrow(refused);
    await expect(ofB.$transaction((tx) => lockItems(tx, A.company.id, [it1.id]))).rejects.toThrow(refused);
    expect(await lineCount(it1.id)).toBe(0);
    // the matching pair posts
    await db(A.company.id).$transaction((tx) => postMovements(tx, A.ctx, [line]));
    expect(await balanceOf(it1.id)).toBe("1");
  });
});

describe("ledger", () => {
  it("keyset pages give the same lines and balances as one full read, both ways", async () => {
    const it1 = await A.item();
    const steps: [("IN" | "OUT"), string][] = [["IN", "10"], ["OUT", "1"], ["IN", "2.5"], ["OUT", "3"], ["IN", "0.5"], ["OUT", "4"], ["IN", "7"]];
    for (const [d, q] of steps) await adjust(A.ctx, it1.id, d, q);
    const full = await getItemLedger(A.ctx, { itemId: it1.id, limit: 100 });
    expect(full.ok).toBe(true);
    if (!full.ok) return;
    expect(full.data.onHand).toBe("12");
    expect(full.data.lines[0].balance).toBe("12");
    expect(full.data.lines.at(-1)!.balance).toBe("10");
    expect(full.data).toMatchObject({ newerCursor: null, olderCursor: null });

    const paged = [];
    let page = await getItemLedger(A.ctx, { itemId: it1.id, limit: 3 });
    for (;;) {
      if (!page.ok) throw new Error(page.error.message);
      paged.push(...page.data.lines);
      if (!page.data.olderCursor) break;
      page = await getItemLedger(A.ctx, { itemId: it1.id, limit: 3, cursor: page.data.olderCursor });
    }
    expect(paged.map((l) => [l.id, l.balance])).toEqual(full.data.lines.map((l) => [l.id, l.balance]));

    // From the oldest page back up with "newer".
    if (!page.ok) return;
    const back = await getItemLedger(A.ctx, { itemId: it1.id, limit: 3, cursor: page.data.newerCursor!, direction: "newer" });
    expect(back.ok && back.data.lines.map((l) => [l.id, l.balance])).toEqual(full.data.lines.slice(3, 6).map((l) => [l.id, l.balance]));
  });

  it("marks reversed lines, entries and who made them", async () => {
    const it1 = await A.item();
    await postOpeningStock(A.ctx, { rows: [{ itemId: it1.id, quantity: "5" }] });
    const out = await adjust(A.ctx, it1.id, "OUT", "2");
    await reverseMovement(A.ctx, { movementId: out.ok ? out.data.line.id! : "" });
    const l = await getItemLedger(A.ctx, { itemId: it1.id });
    expect(l.ok && l.data.hasOpening).toBe(true);
    expect(l.ok && l.data.lines.map((x) => [x.entry, x.quantity, x.balance, x.reversible])).toEqual([
      ["REVERSAL", "2", "5", false],
      ["REMOVED", "-2", "3", false],
      ["OPENING", "5", "5", true],
    ]);
    expect(l.ok && l.data.lines[1].reversedBy).toBe(l.ok && l.data.lines[0].id);
    expect(l.ok && l.data.lines[0].by).toEqual({ userId: A.user.id, name: "QA a" });
  });
});

describe("list filters", () => {
  it("Low, Out and on-hand sort follow the owner's marker rule", async () => {
    const kind = await prisma.itemKind.create({ data: { companyId: A.company.id, name: `QA filter ${tag}`, tracksStock: true } });
    const low = await A.item({ kindId: kind.id, reorderLevel: "5" });
    const out = await A.item({ kindId: kind.id, reorderLevel: "5" });
    const fine = await A.item({ kindId: kind.id, reorderLevel: "5" });
    const noLevel = await A.item({ kindId: kind.id });
    await adjust(A.ctx, low.id, "IN", "3");
    await adjust(A.ctx, fine.id, "IN", "9");
    await adjust(A.ctx, noLevel.id, "IN", "1");
    const ids = async (stock: string, sort = "name_asc") => {
      const r = await listStock(A.ctx, { kindId: kind.id, stock, sort });
      return r.ok ? r.data.rows.map((x) => x.id) : [];
    };
    expect(await ids("low")).toEqual([low.id]);
    expect(await ids("out")).toEqual([out.id]);
    expect(await ids("all", "onhand_asc")).toEqual([out.id, noLevel.id, low.id, fine.id]);
  });
});

describe("database guards", () => {
  it("the trigger refuses UPDATE and DELETE on stock lines", async () => {
    const it1 = await A.item();
    await adjust(A.ctx, it1.id, "IN", "1");
    await expect(prisma.$executeRaw`UPDATE "StockMovement" SET note = 'x' WHERE "itemId" = ${it1.id}`).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`DELETE FROM "StockMovement" WHERE "itemId" = ${it1.id}`).rejects.toThrow(/append-only/);
    expect(await lineCount(it1.id)).toBe(1);
  });

  it("rebuildBalances fixes a corrupted balance and writes an audit row", async () => {
    const it1 = await A.item();
    await adjust(A.ctx, it1.id, "IN", "6");
    await prisma.stockBalance.updateMany({ where: { itemId: it1.id }, data: { quantity: "99" } });
    expect(await checkBalances(A.company.id)).toEqual([expect.objectContaining({ itemId: it1.id, balance: "99", lines: "6" })]);
    const fixed = await rebuildBalances(A.company.id, A.user.id);
    expect(fixed).toEqual([expect.objectContaining({ itemId: it1.id, balance: "99", lines: "6" })]);
    expect(await balanceOf(it1.id)).toBe("6");
    const audit = await prisma.auditLog.findFirst({ where: { companyId: A.company.id, entity: "StockBalance" }, orderBy: { createdAt: "desc" } });
    expect(audit).toMatchObject({ action: "UPDATE", userId: A.user.id, oldValue: { quantity: "99" }, newValue: { quantity: "6" } });
    expect(await checkBalances(A.company.id)).toEqual([]);
  });

  it("refuses NO_LOCATION when the company has no active store", async () => {
    const C = await makeCompany("c");
    const it1 = await C.item();
    await prisma.warehouse.updateMany({ where: { companyId: C.company.id }, data: { isActive: false } });
    expect(await adjust(C.ctx, it1.id, "IN", "1")).toMatchObject({ ok: false, error: { code: "NO_LOCATION" } });
  });
});

describe("flags for the screens", () => {
  it("tracksStock on the ledger item, the item list rows and the item view", async () => {
    const tracked = await A.item();
    const service = await A.item({ kindId: A.service.id });
    for (const [it1, tracks] of [[tracked, true], [service, false]] as const) {
      const l = await getItemLedger(A.ctx, { itemId: it1.id });
      expect(l.ok && l.data.item.tracksStock).toBe(tracks);
      expect((await listItems(A.company.id, { q: it1.sku })).items[0].kind.tracksStock).toBe(tracks);
      expect((await getItem(A.company.id, it1.id))?.kind.tracksStock).toBe(tracks);
    }
  });
});

describe("roles (owner, until T12)", () => {
  const member = async (label: string, role: "ADMIN" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${label}`, email: `${tag}-${label}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId: A.company.id, role } });
    return { companyId: A.company.id, userId: user.id, source: "USER" };
  };

  it("STAFF adjusts but can't enter opening stock or reverse, and an agent acting for them can't either", async () => {
    const staff = await member("staff", "STAFF");
    const agent: Ctx = { ...staff, source: "AGENT", agentId: "moppo" };
    const it1 = await A.item();
    const added = await adjust(staff, it1.id, "IN", "4");
    expect(added.ok).toBe(true);
    expect((await adjust(agent, it1.id, "IN", "1")).ok).toBe(true);
    const id = added.ok ? added.data.line.id! : "";

    const noOpening = { ok: false, error: { code: "FORBIDDEN", message: "Only an owner or admin can enter opening stock." } };
    const noReverse = { ok: false, error: { code: "FORBIDDEN", message: "Only an owner or admin can reverse stock lines." } };
    const it2 = await A.item();
    for (const ctx of [staff, agent]) {
      for (const dryRun of [false, true]) {
        expect(await postOpeningStock(ctx, { rows: [{ itemId: it2.id, quantity: "1" }], dryRun })).toEqual(noOpening);
        expect(await reverseMovement(ctx, { movementId: id, dryRun })).toEqual(noReverse);
      }
    }
    expect(await lineCount(it2.id)).toBe(0);
    expect(await lineCount(it1.id)).toBe(2);

    const none = { opening: false, reverse: false };
    const list = await listStock(staff, { q: it1.sku });
    expect(list.ok && list.data.can).toEqual(none);
    const ledger = await getItemLedger(staff, { itemId: it1.id });
    expect(ledger.ok && ledger.data.can).toEqual(none);
    expect(ledger.ok && ledger.data.lines.map((l) => l.reversible)).toEqual([true, true]); // the line could be reversed, by a manager
    const owner = await getItemLedger(A.ctx, { itemId: it1.id });
    expect(owner.ok && owner.data.can).toEqual({ opening: true, reverse: true });
    expect((await reverseMovement(A.ctx, { movementId: id })).ok).toBe(true);
  });

  it("ADMIN enters opening stock and reverses; a non-member is refused even on reads", async () => {
    const admin = await member("admin", "ADMIN");
    const it1 = await A.item();
    const opened = await postOpeningStock(admin, { rows: [{ itemId: it1.id, quantity: "3" }] });
    expect(opened.ok).toBe(true);
    expect((await reverseMovement(admin, { movementId: opened.ok ? opened.data.rows[0].line.id! : "" })).ok).toBe(true);

    const outsider: Ctx = { companyId: A.company.id, userId: B.user.id, source: "USER" };
    const refused = { ok: false, error: { code: "FORBIDDEN", message: "You are not a member of this company." } };
    expect(await adjust(outsider, it1.id, "IN", "1")).toEqual(refused);
    expect(await listStock(outsider, {})).toEqual(refused);
    expect(await getItemLedger(outsider, { itemId: it1.id })).toEqual(refused);
    expect(await getOnHand(outsider, [it1.id])).toEqual(refused);
    expect(await lineCount(it1.id)).toBe(2);
  });
});

describe("parallel writes", () => {
  it("25 at once on one item all save in turn, or are refused only for a real reason", async () => {
    const F = await makeCompany("f");
    const it1 = await F.item({ unitId: F.piece.id });
    const many = (direction: "IN" | "OUT") => Promise.all(Array.from({ length: 25 }, () => adjust(F.ctx, it1.id, direction, "1")));
    const codes = (rs: Awaited<ReturnType<typeof many>>) => rs.map((r) => (r.ok ? "ok" : r.error.code)).sort();
    expect(codes(await many("IN"))).toEqual(Array(25).fill("ok"));
    expect((await adjust(F.ctx, it1.id, "OUT", "5")).ok).toBe(true);
    expect(codes(await many("OUT"))).toEqual([...Array(5).fill("INSUFFICIENT_STOCK"), ...Array(20).fill("ok")]);
    expect(await balanceOf(it1.id)).toBe("0");
    expect(await checkBalances(F.company.id)).toEqual([]);
  });
});

describe("lock order", () => {
  it("posts, openings and reversals run beside unit renames without a deadlock", async () => {
    const D = await makeCompany("d");
    const units = [D.kg, D.piece];
    const busy = await Promise.all([0, 1, 0].map((u) => D.item({ unitId: units[u].id })));
    for (const it1 of busy) expect((await adjust(D.ctx, it1.id, "IN", "100000")).ok).toBe(true);
    const fresh = await Promise.all(Array.from({ length: 60 }, (_, i) => D.item({ unitId: units[i % 2].id })));
    const results: string[] = [];
    let stop = false;
    let n = 0;
    const loop = async (work: () => Promise<{ ok: boolean; error?: { code: string } } | void>) => {
      while (!stop) {
        try {
          const r = await work();
          results.push(r && !r.ok ? r.error!.code : "ok");
        } catch (e) {
          results.push(String(e));
        }
      }
    };
    const rename = (u: number) => () => renameUnit(D.company.id, units[u].id, { name: `QA ${u} ${n++ % 2}` }, D.user.id);
    const opening = () => {
      const pair = fresh.splice(0, 2);
      return postOpeningStock(D.ctx, { rows: pair.map((i) => ({ itemId: i.id, quantity: "5" })) });
    };
    const reverse = async () => {
      const r = await adjust(D.ctx, busy[2].id, "IN", "1");
      return r.ok ? reverseMovement(D.ctx, { movementId: r.data.line.id! }) : r;
    };
    const runs = [
      loop(() => adjust(D.ctx, busy[0].id, "OUT", "1")),
      loop(() => adjust(D.ctx, busy[1].id, "OUT", "1")),
      loop(reverse),
      loop(() => (fresh.length ? opening() : Promise.resolve())),
      loop(rename(0)),
      loop(rename(1)),
    ];
    await new Promise((r) => setTimeout(r, 5000));
    stop = true;
    await Promise.all(runs);
    // No deadlock (40P01 or RETRY) and no timeout: every call saved.
    expect(results.filter((r) => r !== "ok")).toEqual([]);
    expect(results.length).toBeGreaterThan(10);
    expect(await checkBalances(D.company.id)).toEqual([]);
  });

  it("a deadlock Postgres breaks comes back as RETRY with nothing saved", async () => {
    const E = await makeCompany("e");
    const it1 = await E.item();
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let post: ReturnType<typeof adjust> | undefined;
    // Hold the item, let the post take the unit and queue on the item, then ask
    // for the unit: a cycle. The post has waited longest, so Postgres picks it.
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Item" WHERE id = ${it1.id} FOR UPDATE`;
        post = adjust(E.ctx, it1.id, "IN", "1");
        const queued = () => prisma.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%FOR UPDATE OF i%'`;
        while ((await queued())[0].n === 0) await wait(50);
        await wait(300);
        await tx.$executeRaw`UPDATE "Unit" SET name = name WHERE id = ${E.kg.id}`;
      },
      { timeout: 20_000 }
    );
    expect(await post).toMatchObject({ ok: false, error: { code: "RETRY" } });
    expect(await lineCount(it1.id)).toBe(0);
  });
});
