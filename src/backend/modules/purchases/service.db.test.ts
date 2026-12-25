import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { deleteContact } from "@/backend/modules/contacts/service";
import { deleteItem } from "@/backend/modules/items/service";
import { checkBalances, getItemLedger, postAdjustment } from "@/backend/modules/stock/service";
import { todayIst } from "@/backend/modules/payments/schema";
import type { PurchaseView, SaveDraftInput } from "./schema";
import {
  cancelPurchase,
  copyPurchase,
  discardDraft,
  getPurchase,
  getSupplierSummary,
  listPurchases,
  receivePurchase,
  savePurchaseDraft,
  searchPurchaseItems,
  searchSuppliers,
} from "./service";

// Runs against the Neon test branch only (test/db-setup.ts). Bills and stock
// lines can't be deleted, so each run makes its own QA companies and leaves them there.

const tag = `qa${Date.now()}`;
const GSTIN_MH = "27AAAAA0000A1Z5"; // made-up, valid format
const GSTIN_GJ = "24AAAAA0000A1Z5";
type Registration = "REGULAR" | "COMPOSITION" | "UNREGISTERED" | null;

async function makeCompany(label: string, registration: Registration = "REGULAR") {
  const company = await prisma.company.create({
    data: {
      name: `QA ${label} ${tag}`,
      ...(registration
        ? { gstRegistration: registration, stateCode: "27", taxId: registration === "UNREGISTERED" ? null : GSTIN_MH }
        : {}),
    },
  });
  const member = async (who: string, role: "OWNER" | "ADMIN" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${who}`, email: `${tag}-${label}-${who}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role } });
    return { companyId: company.id, userId: user.id, source: "USER" };
  };
  await prisma.warehouse.create({ data: { companyId: company.id, name: "Main Store", isDefault: true } });
  const kind = (name: string, over: { tracksStock?: boolean; canBuy?: boolean }) =>
    prisma.itemKind.create({ data: { companyId: company.id, name, tracksStock: over.tracksStock ?? true, canBuy: over.canBuy ?? true } });
  const material = await kind("Material", {});
  const service = await kind("Service", { tracksStock: false });
  const product = await kind("Product", { canBuy: false });
  const piece = await prisma.unit.create({ data: { companyId: company.id, name: "Piece", wholeNumbers: true } });
  const kg = await prisma.unit.create({ data: { companyId: company.id, name: "Kilogram" } });
  let n = 0;
  const item = (over: { kindId?: string; unitId?: string; taxRate?: string; isActive?: boolean; costPrice?: string } = {}) =>
    prisma.item.create({
      data: {
        companyId: company.id, kindId: over.kindId ?? material.id, unitId: over.unitId ?? kg.id,
        unit: over.unitId === piece.id ? "Piece" : "Kilogram", sku: `QA-${label}-${++n}`, name: `QA ${label} item ${n}`,
        hsn: "9405", taxRate: over.taxRate ?? "18", isActive: over.isActive ?? true, costPrice: over.costPrice ?? "0",
      },
    });
  const supplier = (taxId: string | null = GSTIN_MH, over: { type?: "SUPPLIER" | "BOTH" | "CUSTOMER"; isActive?: boolean } = {}) =>
    prisma.contact.create({
      data: { companyId: company.id, type: over.type ?? "SUPPLIER", name: `QA supplier ${tag} ${++n}`, taxId, isActive: over.isActive ?? true },
    });
  return {
    company, item, supplier, material, service, product, piece, kg,
    owner: await member("owner", "OWNER"), admin: await member("admin", "ADMIN"), staff: await member("staff", "STAFF"),
  };
}
type Co = Awaited<ReturnType<typeof makeCompany>>;

let A: Co; // Regular, Maharashtra
let B: Co; // another company
let C: Co; // Composition
let U: Co; // Not registered
let N: Co; // no GST details yet
beforeAll(async () => {
  [A, B, C, U, N] = [await makeCompany("a"), await makeCompany("b"), await makeCompany("c", "COMPOSITION"), await makeCompany("u", "UNREGISTERED"), await makeCompany("n", null)];
});

afterEach(async () => {
  for (const co of [A, B, C, U, N]) expect(await checkBalances(co.company.id)).toEqual([]);
});

let billCounter = 0;
const input = (supplierId: string, lines: SaveDraftInput["lines"], over: Partial<SaveDraftInput> = {}): SaveDraftInput => ({
  supplierId, billNo: `QB-${tag}-${++billCounter}`, billDate: "2026-12-01", lines, requestId: randomUUID(), ...over,
});
const l = (itemId: string, quantity: string, rate: string, over: object = {}) => ({ itemId, quantity, rate, ...over });

async function draft(ctx: Ctx, supplierId: string, lines: SaveDraftInput["lines"], over: Partial<SaveDraftInput> = {}): Promise<PurchaseView> {
  const r = await savePurchaseDraft(ctx, input(supplierId, lines, over));
  if (!r.ok || !r.data.purchase) throw new Error(r.ok ? "no purchase" : r.error.message);
  return r.data.purchase;
}
async function receive(ctx: Ctx, p: { id: string; version: number }) {
  const r = await receivePurchase(ctx, { id: p.id, version: p.version });
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
}
const onHand = async (itemId: string) => (await prisma.stockBalance.findFirst({ where: { itemId } }))?.quantity.toString() ?? "0";
const costOf = async (itemId: string) => (await prisma.item.findUniqueOrThrow({ where: { id: itemId } })).costPrice.toString();
const movements = (purchaseId: string) => prisma.stockMovement.findMany({ where: { refId: purchaseId }, orderBy: { idempotencyKey: "asc" } });
const audits = (companyId: string, entity: string, entityId?: string) => prisma.auditLog.count({ where: { companyId, entity, ...(entityId ? { entityId } : {}) } });
const bills = (companyId: string) => prisma.purchase.count({ where: { companyId } });
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "OK" : r.error?.code);

describe("saving a draft", () => {
  it("saves lines with GST worked out, snapshots, source and audit; the draft has no number and no stock", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const it2 = await A.item({ taxRate: "5" });
    const p = await draft(A.owner, sup.id, [l(it1.id, "10", "100"), l(it2.id, "3", "33.33", { discountPercent: "10" })], { note: "qa note" });
    expect(p).toMatchObject({
      status: "DRAFT", number: null, version: 1, supplyType: "INTRA", supplyTypeDerived: true, note: "qa note", source: "USER", agentId: null,
      supplier: { id: sup.id, gstin: GSTIN_MH, stateCode: "27", stateName: "Maharashtra" },
      can: { edit: true, receive: true, discard: true, cancel: false, copy: true },
      totals: { subtotal: "1089.99", cgst: "92.25", sgst: "92.25", igst: "0", roundOff: "0", total: "1274.49", gstTotal: "184.5" },
    });
    expect(p.lines[0]).toMatchObject({ lineNo: 1, itemName: it1.name, hsn: "9405", unitName: "Kilogram", taxableAmount: "1000", cgst: "90", sgst: "90", lineTotal: "1180", tracksStock: true });
    expect(p.lines[1]).toMatchObject({ lineNo: 2, taxRate: "5", taxableAmount: "89.99", lineTotal: "94.49" });
    expect(await movements(p.id)).toEqual([]);
    expect(await onHand(it1.id)).toBe("0");
    expect(await audits(A.company.id, "Purchase", p.id)).toBe(1);
  });

  it("other state gives IGST; a supplier without a GSTIN takes the chosen supply type", async () => {
    const it1 = await A.item();
    const gj = await A.supplier(GSTIN_GJ);
    expect(await draft(A.owner, gj.id, [l(it1.id, "10", "100")])).toMatchObject({ supplyType: "INTER", totals: { cgst: "0", sgst: "0", igst: "180", total: "1180" } });
    const none = await A.supplier(null);
    const same = await draft(A.owner, none.id, [l(it1.id, "10", "100")]);
    expect(same).toMatchObject({ supplyType: "INTRA", supplyTypeDerived: false, supplier: { gstin: null, stateCode: null } });
    expect(await draft(A.owner, none.id, [l(it1.id, "10", "100")], { supplyType: "INTER" })).toMatchObject({ supplyType: "INTER", totals: { igst: "180" } });
  });

  it("a printed total within ₹1 becomes the round-off; further off is BILL_TOTAL_MISMATCH", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    expect(await draft(A.owner, sup.id, [l(it1.id, "10", "100")], { printedTotal: "1180.40" })).toMatchObject({ totals: { roundOff: "0.4", total: "1180.4" } });
    const r = await savePurchaseDraft(A.owner, input(sup.id, [l(it1.id, "10", "100")], { printedTotal: "1182" }));
    expect(r).toMatchObject({ ok: false, error: { code: "BILL_TOTAL_MISMATCH", field: "printedTotal" } });
    expect(!r.ok && r.error.message).toBe("Moppo ERP works out ₹1,180.00 but the bill says ₹1,182.00. That's more than ₹1 apart. Check quantities, rates and GST %.");
  });

  it("a retry with the same requestId returns the same draft; the same values again change nothing; an edit bumps the version", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const body = input(sup.id, [l(it1.id, "1", "50")]);
    const first = await savePurchaseDraft(A.owner, body);
    const again = await savePurchaseDraft(A.owner, body);
    expect(first.ok && again.ok && again.data.purchase?.id === first.data.purchase?.id).toBe(true);
    expect(again).toMatchObject({ ok: true, data: { replayed: true, changed: false } });
    expect(await prisma.purchase.count({ where: { supplierId: sup.id } })).toBe(1);

    const p = first.ok ? (first.data.purchase as PurchaseView) : null;
    if (!p) throw new Error("no draft");
    const n = await audits(A.company.id, "Purchase", p.id);
    const same = await savePurchaseDraft(A.owner, { ...body, requestId: undefined, id: p.id, version: p.version });
    expect(same).toMatchObject({ ok: true, data: { changed: false, purchase: { version: 1 } } });
    expect(await audits(A.company.id, "Purchase", p.id)).toBe(n);

    const edited = await savePurchaseDraft(A.admin, { ...body, requestId: undefined, id: p.id, version: p.version, lines: [l(it1.id, "2", "50")] });
    expect(edited).toMatchObject({ ok: true, data: { changed: true, purchase: { version: 2, totals: { subtotal: "100" } } } });
    expect(await audits(A.company.id, "Purchase", p.id)).toBe(n + 1);
    // the old version is now stale
    const stale = await savePurchaseDraft(A.owner, { ...body, requestId: undefined, id: p.id, version: p.version, note: "late" });
    expect(code(stale)).toBe("STALE");
    expect((await getPurchase(A.owner, p.id)).ok && (await prisma.purchase.findUniqueOrThrow({ where: { id: p.id } })).note).toBeNull();
  });

  it("a double-clicked Save of a new bill makes one draft and no false duplicate", async () => {
    const sup = await A.supplier();
    const body = input(sup.id, [l((await A.item()).id, "1", "10")]);
    const rs = await Promise.all([1, 2, 3, 4].map(() => savePurchaseDraft(A.owner, body)));
    expect(rs.map(code)).toEqual(Array(4).fill("OK"));
    expect(new Set(rs.map((r) => (r.ok ? r.data.purchase?.id : null))).size).toBe(1);
    expect(await prisma.purchase.count({ where: { supplierId: sup.id } })).toBe(1);
  });

  it("_ and % in a bill number are ordinary characters, and a preview needs no supplier yet", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    await draft(A.owner, sup.id, [l(it1.id, "1", "10")], { billNo: `WC-1-${tag}` });
    expect(code(await savePurchaseDraft(A.owner, input(sup.id, [l(it1.id, "1", "10")], { billNo: `WC_1-${tag}` })))).toBe("OK");
    expect(code(await savePurchaseDraft(A.owner, input(sup.id, [l(it1.id, "1", "10")], { billNo: "%" })))).toBe("OK");
    const r = await savePurchaseDraft(A.owner, { lines: [l(it1.id, "10", "100")], supplyType: "INTER", dryRun: true });
    expect(r).toMatchObject({ ok: true, data: { preview: { supplyType: "INTER", supplyTypeDerived: false, totals: { igst: "180", total: "1180" } } } });
    expect(await savePurchaseDraft(A.owner, input("", [l(it1.id, "1", "10")]))).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", field: "supplierId" } });
  });

  it("a draft may have no lines yet, and can't be received until it has", async () => {
    const p = await draft(A.owner, (await A.supplier()).id, []);
    expect(p).toMatchObject({ lines: [], totals: { total: "0" } });
    expect(await receivePurchase(A.owner, { id: p.id, version: p.version })).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", message: "Add at least one item." } });
  });

  it("a dry run returns the totals and writes nothing", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const n = await bills(A.company.id);
    const r = await savePurchaseDraft(A.owner, { supplierId: sup.id, billNo: "", billDate: "", lines: [l(it1.id, "10", "100")], dryRun: true });
    expect(r).toMatchObject({
      ok: true,
      data: { purchase: null, replayed: false, preview: { supplyType: "INTRA", claimsInputTax: true, totals: { total: "1180", gstTotal: "180" }, lines: [{ lineNo: 1, taxableAmount: "1000", lineTotal: "1180" }] } },
    });
    expect(await bills(A.company.id)).toBe(n);
  });

  it("refuses bad suppliers, items, quantities and a clashing bill number, naming each bad line", async () => {
    const sup = await A.supplier();
    const customer = await A.supplier(null, { type: "CUSTOMER" });
    const gone = await A.supplier(GSTIN_MH, { isActive: false });
    const both = await A.supplier(GSTIN_MH, { type: "BOTH" });
    for (const s of [customer, gone]) {
      expect(await savePurchaseDraft(A.owner, input(s.id, [l("x", "1", "1")]))).toMatchObject({ ok: false, error: { code: "SUPPLIER_INVALID", field: "supplierId" } });
    }
    expect((await savePurchaseDraft(A.owner, input(both.id, [l((await A.item()).id, "1", "1")]))).ok).toBe(true);
    const ok = await A.item();
    const piece = await A.item({ unitId: A.piece.id });
    const archived = await A.item({ isActive: false });
    const svc = await A.item({ kindId: A.service.id });
    const prod = await A.item({ kindId: A.product.id });
    const r = await savePurchaseDraft(A.owner, input(sup.id, [l(ok.id, "1", "1"), l(piece.id, "1.5", "1"), l(archived.id, "1", "1"), l(prod.id, "1", "1"), l("missing", "1", "1")]));
    expect(r).toMatchObject({ ok: false, error: { code: "WHOLE_NUMBER_REQUIRED", field: "lines.1.quantity", message: "Pieces can't be fractions. Enter a whole number." } });
    expect(!r.ok && Object.keys(r.error.details ?? {}).sort()).toEqual(["lines.1.quantity", "lines.2.itemId", "lines.3.itemId", "lines.4.itemId"]);
    expect(code(await savePurchaseDraft(A.owner, input(sup.id, [l(prod.id, "1", "1")])))).toBe("ITEM_NOT_BUYABLE");
    expect(code(await savePurchaseDraft(A.owner, input(sup.id, [l(archived.id, "1", "1")])))).toBe("ITEM_ARCHIVED");
    expect((await savePurchaseDraft(A.owner, input(sup.id, [l(svc.id, "1", "1")]))).ok).toBe(true); // a service can be bought
    const many = Array.from({ length: 101 }, () => l(ok.id, "1", "1"));
    expect(code(await savePurchaseDraft(A.owner, input(sup.id, many)))).toBe("TOO_MANY_LINES");
    expect(code(await savePurchaseDraft(A.owner, input(sup.id, [l(ok.id, "99999999", "99999999")])))).toBe("INVALID_INPUT");
  });

  it("the same bill number from the same supplier is refused (any case), also in a race; a cancelled one doesn't count", async () => {
    const sup = await A.supplier();
    const other = await A.supplier();
    const it1 = await A.item();
    const first = await draft(A.owner, sup.id, [l(it1.id, "1", "10")], { billNo: `DUP-${tag}` });
    const dup = await savePurchaseDraft(A.owner, input(sup.id, [l(it1.id, "1", "10")], { billNo: `dup-${tag}` }));
    expect(dup).toMatchObject({ ok: false, error: { code: "DUPLICATE_BILL", field: "billNo", message: `You already entered bill dup-${tag} from this supplier.` } });
    expect((await savePurchaseDraft(A.owner, input(other.id, [l(it1.id, "1", "10")], { billNo: `DUP-${tag}` }))).ok).toBe(true);

    const race = await Promise.all([1, 2, 3, 4].map(() => savePurchaseDraft(A.owner, input(sup.id, [l(it1.id, "1", "10")], { billNo: `RACE-${tag}` }))));
    expect(race.filter((r) => r.ok)).toHaveLength(1);
    expect(race.filter((r) => !r.ok).every((r) => !r.ok && r.error.code === "DUPLICATE_BILL")).toBe(true);

    expect((await discardDraft(A.owner, { id: first.id, version: first.version })).ok).toBe(true);
    expect((await savePurchaseDraft(A.owner, input(sup.id, [l(it1.id, "1", "10")], { billNo: `DUP-${tag}` }))).ok).toBe(true);
  });
});

describe("receiving", () => {
  it("numbers the bill, puts stock in, sets cost price, freezes the details and audits it", async () => {
    const sup = await A.supplier();
    const it1 = await A.item({ costPrice: "50" });
    await postAdjustment(A.owner, { itemId: it1.id, direction: "IN", quantity: "5", note: "qa start", requestId: randomUUID() });
    const p = await draft(A.owner, sup.id, [l(it1.id, "10", "100")]);

    const dry = await receivePurchase(A.owner, { id: p.id, version: p.version, dryRun: true });
    expect(dry).toMatchObject({
      ok: true,
      data: { replayed: false, lines: [{ lineNo: 1, itemId: it1.id, unit: "Kilogram", tracksStock: true, onHandBefore: "5", onHandAfter: "15", unitCost: "100", costPriceBefore: "50", costPriceAfter: "100" }] },
    });
    expect((await prisma.purchase.findUniqueOrThrow({ where: { id: p.id } })).number).toBeNull();
    expect(await onHand(it1.id)).toBe("5");

    const done = await receive(A.admin, p);
    expect(done.replayed).toBe(false);
    expect(done.purchase).toMatchObject({
      status: "RECEIVED", version: 2, registration: "REGULAR", claimsInputTax: true, companyStateCode: "27",
      can: { edit: false, receive: false, discard: false, cancel: true, copy: true },
    });
    expect(done.purchase.number).toMatch(/^PUR\/\d{4}-\d{2}\/\d{4}$/);
    expect(done.lines[0]).toMatchObject({ onHandBefore: "5", onHandAfter: "15" });
    expect(await onHand(it1.id)).toBe("15");
    expect(await costOf(it1.id)).toBe("100");

    const [m] = await movements(p.id);
    expect(m).toMatchObject({ type: "PURCHASE_IN", refType: "PURCHASE", idempotencyKey: `PURCHASE:${p.id}:1`, createdById: A.admin.userId, source: "USER" });
    expect(m.quantity.toString()).toBe("10");
    expect(m.unitCost?.toString()).toBe("100");
    expect(m.note).toBe(`Bill ${p.billNo} from ${sup.name}`);

    const row = await prisma.purchase.findUniqueOrThrow({ where: { id: p.id } });
    expect(row).toMatchObject({ companyGstin: GSTIN_MH, companyStateCode: "27", companyGstRegistration: "REGULAR", receivedById: A.admin.userId, supplierGstin: GSTIN_MH });
    expect(await prisma.auditLog.findMany({ where: { entityId: p.id, action: "RECEIVE" } })).toHaveLength(1);
    const costAudit = await prisma.auditLog.findFirstOrThrow({ where: { entity: "Item", entityId: it1.id, action: "UPDATE" } });
    expect(costAudit).toMatchObject({ oldValue: { costPrice: "50" }, newValue: { costPrice: "100", reason: `cost price from ${done.purchase.number}` } });

    // the ledger links the line to the bill
    const ledger = await getItemLedger(A.owner, { itemId: it1.id });
    expect(ledger.ok && ledger.data.lines[0]).toMatchObject({ entry: "ADDED", refType: "PURCHASE", refId: p.id, purchaseNumber: done.purchase.number, unitCost: "100", balance: "15" });
  });

  it("receiving again changes nothing and says replayed; a stale version is refused", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const p = await draft(A.owner, sup.id, [l(it1.id, "4", "25")]);
    const stale = await receivePurchase(A.owner, { id: p.id, version: p.version + 5 });
    expect(code(stale)).toBe("STALE");
    const first = await receive(A.owner, p);
    const again = await receivePurchase(A.owner, { id: p.id, version: first.purchase.version });
    expect(again).toMatchObject({ ok: true, data: { replayed: true, lines: [], purchase: { number: first.purchase.number } } });
    expect(await onHand(it1.id)).toBe("4");
    expect(await movements(p.id)).toHaveLength(1);
  });

  it("an item on two lines: cost price from the last line, stock adds up, preview adds up too", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const p = await draft(A.owner, sup.id, [l(it1.id, "10", "100"), l(it1.id, "5", "120")]);
    const dry = await receivePurchase(A.owner, { id: p.id, version: p.version, dryRun: true });
    expect(dry.ok && dry.data.lines.map((x) => [x.onHandBefore, x.onHandAfter])).toEqual([["0", "10"], ["10", "15"]]);
    await receive(A.owner, p);
    expect(await onHand(it1.id)).toBe("15");
    expect(await costOf(it1.id)).toBe("120");
    expect((await movements(p.id)).map((m) => m.unitCost?.toString())).toEqual(["100", "120"]);
  });

  it("Regular claims GST back (cost = taxable); Composition and Not registered add it to the cost", async () => {
    for (const [co, expected] of [[A, "100"], [C, "118"], [U, "118"]] as const) {
      const sup = await co.supplier();
      const it1 = await co.item();
      const p = await draft(co.owner, sup.id, [l(it1.id, "10", "100")]);
      const done = await receive(co.owner, p);
      expect(done.purchase.claimsInputTax).toBe(co === A);
      expect(await costOf(it1.id)).toBe(expected);
      expect((await movements(p.id))[0].unitCost?.toString()).toBe(expected);
    }
  });

  it("typed GST survives receive and not copy; a line marked unclaimable adds its GST to cost", async () => {
    const sup = await A.supplier();
    const [it1, it2] = [await A.item(), await A.item()];
    const lines = [l(it1.id, "10", "100"), l(it2.id, "1", "100", { gstNotClaimable: true })];
    const refused = await savePurchaseDraft(A.owner, input(sup.id, lines, { billCgst: "101" }));
    expect(refused).toMatchObject({ ok: false, error: { code: "GST_MISMATCH", field: "billCgst" } });

    const p = await draft(A.owner, sup.id, lines, { billCgst: "99.50", billSgst: "99.50" });
    const typed = { billCgst: "99.5", billIgst: null, totals: { cgst: "99.5", total: "1299", gstTotal: "199", inputTaxCredit: "181", gstAddedToCost: "18" } };
    expect(p).toMatchObject(typed);
    const done = await receive(A.owner, p);
    expect(done.purchase).toMatchObject(typed);
    expect(done.purchase.lines.map((x) => [x.cgst, x.gstNotClaimable])).toEqual([["90.5", false], ["9", true]]);
    expect([await costOf(it1.id), await costOf(it2.id)]).toEqual(["100", "118"]);

    const copy = await copyPurchase(A.owner, { id: p.id, requestId: randomUUID() });
    expect(copy.ok && copy.data.purchase).toMatchObject({ billCgst: null, billSgst: null, totals: { cgst: "99", total: "1298" } });
    expect(copy.ok && copy.data.purchase.lines.map((x) => [x.cgst, x.gstNotClaimable])).toEqual([["90", false], ["9", true]]);
  });

  it("unit cost is kept to 4 decimals and the item's cost price to 2", async () => {
    const sup = await A.supplier();
    const it1 = await A.item({ taxRate: "0" });
    // taxable = round2(3 x 50 x 66.67%) = 100.01; 100.01 / 3 = 33.33666...
    const p = await draft(A.owner, sup.id, [l(it1.id, "3", "50", { discountPercent: "33.33" })]);
    expect(p.totals.subtotal).toBe("100.01");
    await receive(A.owner, p);
    expect((await movements(p.id))[0].unitCost?.toString()).toBe("33.3367");
    expect(await costOf(it1.id)).toBe("33.34");
  });

  it("a service item gets no stock line but its cost price is set", async () => {
    const sup = await A.supplier();
    const svc = await A.item({ kindId: A.service.id });
    const p = await draft(A.owner, sup.id, [l(svc.id, "2", "500")]);
    const done = await receive(A.owner, p);
    expect(done.lines[0]).toMatchObject({ tracksStock: false, onHandBefore: null, onHandAfter: null, unitCost: null, costPriceAfter: "500" });
    expect(await movements(p.id)).toEqual([]);
    expect(await costOf(svc.id)).toBe("500");
  });

  it("refuses until the company's GST details are complete, and says so in can.receive", async () => {
    const sup = await N.supplier();
    const it1 = await N.item();
    const p = await draft(N.owner, sup.id, [l(it1.id, "1", "10")]);
    expect(p.can.receive).toBe(false);
    expect(p.companyComplete).toBe(false);
    expect(await receivePurchase(N.owner, { id: p.id, version: p.version })).toMatchObject({ ok: false, error: { code: "COMPANY_PROFILE_MISSING" } });
    expect(await onHand(it1.id)).toBe("0");
  });

  it("refuses with the line named when an item was archived since the draft; nothing is saved", async () => {
    const sup = await A.supplier();
    const good = await A.item();
    const piece = await A.item({ unitId: A.piece.id });
    const p = await draft(A.owner, sup.id, [l(good.id, "1", "10"), l(piece.id, "2", "10")]);
    await prisma.item.update({ where: { id: piece.id }, data: { isActive: false } });
    const r = await receivePurchase(A.owner, { id: p.id, version: p.version });
    expect(r).toMatchObject({ ok: false, error: { code: "ITEM_ARCHIVED", message: "Line 2: This item is archived.", field: "lines.1.itemId" } });
    await prisma.item.update({ where: { id: piece.id }, data: { isActive: true } });
    expect(await onHand(good.id)).toBe("0");
    expect((await prisma.purchase.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("DRAFT");
  });

  it("the duplicate check runs again on receive", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const a = await draft(A.owner, sup.id, [l(it1.id, "1", "10")], { billNo: `LATE-${tag}` });
    const b = await draft(A.owner, sup.id, [l(it1.id, "1", "10")], { billNo: `LATE2-${tag}` });
    await prisma.purchase.update({ where: { id: b.id }, data: { billNo: `LATE-${tag}` } }); // as if made by an older version
    expect(code(await receivePurchase(A.owner, { id: b.id, version: b.version }))).toBe("DUPLICATE_BILL");
    expect((await discardDraft(A.owner, { id: b.id, version: b.version })).ok).toBe(true);
    expect((await receive(A.owner, a)).purchase.status).toBe("RECEIVED");
  });

  it("two parallel receives of one bill give one number and one stock line", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const p = await draft(A.owner, sup.id, [l(it1.id, "6", "10")]);
    const rs = await Promise.all([1, 2, 3].map(() => receivePurchase(A.owner, { id: p.id, version: p.version })));
    expect(rs.every((r) => r.ok)).toBe(true); // the others wait, then see it received
    expect(rs.filter((r) => r.ok && !r.data.replayed)).toHaveLength(1);
    expect(new Set(rs.map((r) => (r.ok ? r.data.purchase.number : null))).size).toBe(1);
    expect(await onHand(it1.id)).toBe("6");
    expect(await movements(p.id)).toHaveLength(1);
  });

  it("20 parallel receives in a new company get PUR numbers 1 to 20 with no gaps", async () => {
    const co = await makeCompany("seq");
    const sup = await co.supplier();
    // Saved one by one: saves for one supplier queue on its lock, and 20 at once can pass the 20 s limit from a distant machine.
    const drafts: PurchaseView[] = [];
    for (let i = 0; i < 20; i++) drafts.push(await draft(co.owner, sup.id, [l((await co.item()).id, "1", "10")]));
    const rs = await Promise.all(drafts.map((p) => receivePurchase(co.owner, { id: p.id, version: p.version })));
    expect(rs.every((r) => r.ok && !r.data.replayed)).toBe(true);
    const numbers = (await prisma.purchase.findMany({ where: { companyId: co.company.id, status: "RECEIVED" } })).map((p) => Number(p.number?.split("/")[2])).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect((await prisma.numberSequence.findFirstOrThrow({ where: { companyId: co.company.id } })).next).toBe(21);
    expect(await checkBalances(co.company.id)).toEqual([]);
  }, 120_000);

  it("bills with the same items in opposite order, received together, don't deadlock", async () => {
    const sup = await A.supplier();
    const x = await A.item();
    const y = await A.item();
    const bs = await Promise.all(
      Array.from({ length: 6 }, (_, i) => draft(A.owner, sup.id, i % 2 ? [l(x.id, "1", "10"), l(y.id, "1", "10")] : [l(y.id, "1", "10"), l(x.id, "1", "10")]))
    );
    const rs = await Promise.all(bs.map((p) => receivePurchase(A.owner, { id: p.id, version: p.version })));
    expect(rs.map(code)).toEqual(Array(6).fill("OK"));
    expect(await onHand(x.id)).toBe("6");
    expect(await onHand(y.id)).toBe("6");
  }, 60_000);

  // The plan's 5 s is for the app next to the database; from far away each round trip adds ~70 ms.
  it("a 100-line bill receives in under 8 seconds", async () => {
    const sup = await A.supplier();
    const items = await Promise.all(Array.from({ length: 100 }, () => A.item()));
    const p = await draft(A.owner, sup.id, items.map((i) => l(i.id, "2", "10")));
    const t = Date.now();
    await receive(A.owner, p);
    expect(Date.now() - t).toBeLessThan(8000);
    expect(await onHand(items[99].id)).toBe("2");
  }, 60_000);
});

describe("cancelling and discarding", () => {
  it("cancel takes the stock back exactly, keeps the bill, and a second cancel is a replay", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const p = await draft(A.owner, sup.id, [l(it1.id, "10", "100")]);
    const done = await receive(A.owner, p);

    const dry = await cancelPurchase(A.owner, { id: p.id, version: done.purchase.version, dryRun: true });
    expect(dry).toMatchObject({ ok: true, data: { replayed: false, lines: [{ lineNo: 1, onHandBefore: "10", onHandAfter: "0" }] } });
    expect(await onHand(it1.id)).toBe("10");

    const r = await cancelPurchase(A.admin, { id: p.id, version: done.purchase.version, reason: "qa wrong supplier" });
    expect(r).toMatchObject({ ok: true, data: { replayed: false, purchase: { status: "CANCELLED", number: done.purchase.number, cancelReason: "qa wrong supplier", can: { cancel: false, edit: false } } } });
    expect(await onHand(it1.id)).toBe("0");
    const ms = await movements(p.id);
    expect(ms.map((m) => [m.idempotencyKey, m.quantity.toString(), m.type])).toEqual([[`PURCHASE:${p.id}:1`, "10", "PURCHASE_IN"], [`PURCHASE_CANCEL:${p.id}:1`, "-10", "PURCHASE_IN"]]);
    const view = r.ok ? r.data.purchase : null;
    expect(view?.history.map((h) => h.event)).toEqual(["CREATED", "RECEIVED", "CANCELLED"]);
    expect(view?.stock.map((s) => s.kind)).toEqual(["RECEIVED", "CANCELLED"]);

    const again = await cancelPurchase(A.owner, { id: p.id, version: view?.version ?? 0, reason: "qa again" });
    expect(again).toMatchObject({ ok: true, data: { replayed: true } });
    expect(await movements(p.id)).toHaveLength(2);
    expect(await audits(A.company.id, "Purchase", p.id)).toBe(3); // create, receive, cancel
  });

  it("is refused when some of the stock has been used, naming what's left; nothing changes", async () => {
    const sup = await A.supplier();
    const used = await A.item();
    const fine = await A.item();
    const p = await draft(A.owner, sup.id, [l(fine.id, "5", "10"), l(used.id, "10", "10")]);
    const done = await receive(A.owner, p);
    await postAdjustment(A.owner, { itemId: used.id, direction: "OUT", quantity: "4", note: "qa used", requestId: randomUUID() });
    const r = await cancelPurchase(A.owner, { id: p.id, version: done.purchase.version, reason: "qa try" });
    expect(r).toMatchObject({ ok: false, error: { code: "INSUFFICIENT_STOCK", field: "lines.1.quantity" } });
    expect(!r.ok && r.error.message).toBe(`Can't cancel: only 6 of the 10 Kilogram of ${used.name} from this bill are still in stock.`);
    expect(await onHand(fine.id)).toBe("5");
    expect(await onHand(used.id)).toBe("6");
    expect((await prisma.purchase.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("RECEIVED");
  });

  it("the cancel preview adds up an item on two lines, like the real cancel", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const p = await draft(A.owner, sup.id, [l(it1.id, "10", "10"), l(it1.id, "5", "10")]);
    const done = await receive(A.owner, p);
    const ask = (dryRun: boolean) => cancelPurchase(A.owner, { id: p.id, version: done.purchase.version, reason: "qa two lines", dryRun });
    const full = await ask(true);
    expect(full.ok && full.data.lines.map((x) => [x.onHandBefore, x.onHandAfter])).toEqual([["15", "5"], ["5", "0"]]);
    await postAdjustment(A.owner, { itemId: it1.id, direction: "OUT", quantity: "4", note: "qa used", requestId: randomUUID() });
    const message = `Can't cancel: only 1 of the 5 Kilogram of ${it1.name} from this bill are still in stock.`;
    for (const dryRun of [true, false]) {
      expect(await ask(dryRun)).toMatchObject({ ok: false, error: { code: "INSUFFICIENT_STOCK", message, field: "lines.1.quantity" } });
    }
    expect(await onHand(it1.id)).toBe("11");
  });

  it("staff can't cancel (also not a preview); an archived or retyped item doesn't block it", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const p = await draft(A.admin, sup.id, [l(it1.id, "3", "10")]);
    const done = await receive(A.admin, p); // any manager receives
    expect(done.purchase.can.cancel).toBe(true);
    for (const dryRun of [true, false]) {
      expect(await cancelPurchase(A.staff, { id: p.id, version: done.purchase.version, reason: "qa no", dryRun })).toMatchObject({ ok: false, error: { code: "FORBIDDEN", message: "Only an owner or admin can cancel a received bill." } });
    }
    await prisma.item.update({ where: { id: it1.id }, data: { isActive: false } });
    await prisma.itemKind.update({ where: { id: A.material.id }, data: { tracksStock: false } });
    const r = await cancelPurchase(A.owner, { id: p.id, version: done.purchase.version, reason: "qa archived" });
    await prisma.itemKind.update({ where: { id: A.material.id }, data: { tracksStock: true } });
    expect(r.ok).toBe(true);
    expect(await onHand(it1.id)).toBe("0");
  });

  it("a draft can't be cancelled and a received bill can't be discarded; discard keeps the draft as Cancelled with no number", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const d = await draft(A.admin, sup.id, [l(it1.id, "1", "10")]);
    expect(code(await cancelPurchase(A.owner, { id: d.id, version: d.version, reason: "qa no" }))).toBe("WRONG_STATUS");
    const gone = await discardDraft(A.admin, { id: d.id, version: d.version });
    expect(gone).toMatchObject({ ok: true, data: { replayed: false, purchase: { status: "CANCELLED", number: null, history: [{ event: "CREATED" }, { event: "DISCARDED" }] } } });
    expect(await discardDraft(A.admin, { id: d.id, version: d.version + 1 })).toMatchObject({ ok: true, data: { replayed: true } });
    expect(code(await receivePurchase(A.owner, { id: d.id, version: d.version + 1 }))).toBe("WRONG_STATUS");
    expect(code(await savePurchaseDraft(A.owner, { ...input(sup.id, [l(it1.id, "1", "10")]), requestId: undefined, id: d.id, version: d.version + 1 }))).toBe("WRONG_STATUS");
    const r = await draft(A.owner, sup.id, [l(it1.id, "1", "10")]);
    const done = await receive(A.owner, r);
    expect(code(await discardDraft(A.owner, { id: r.id, version: done.purchase.version }))).toBe("WRONG_STATUS");
  });
});

describe("copy", () => {
  it("makes a new draft with the same supplier, bill number, dates, lines and note; a retry returns the same copy", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const p = await draft(A.owner, sup.id, [l(it1.id, "10", "100")], { note: "qa copy", dueDate: "2026-12-20" });
    const done = await receive(A.owner, p);
    const requestId = randomUUID();
    const c = await copyPurchase(A.admin, { id: p.id, requestId });
    expect(c).toMatchObject({
      ok: true,
      data: { replayed: false, purchase: { status: "DRAFT", number: null, version: 1, billNo: p.billNo, billDate: "2026-12-01", dueDate: "2026-12-20", note: "qa copy", totals: { total: "1180" }, supplier: { id: sup.id }, createdBy: { userId: A.admin.userId } } },
    });
    const copy = c.ok ? c.data.purchase : null;
    expect(copy?.id).not.toBe(p.id);
    expect(copy?.lines.map((x) => [x.itemId, x.quantity, x.rate])).toEqual([[it1.id, "10", "100"]]);
    expect(await copyPurchase(A.admin, { id: p.id, requestId })).toMatchObject({ ok: true, data: { replayed: true, purchase: { id: copy?.id } } });
    // the copy is not checked for the bill number until it is saved or received
    expect(code(await receivePurchase(A.owner, { id: copy?.id ?? "", version: 1 }))).toBe("DUPLICATE_BILL");
    const fixed = await savePurchaseDraft(A.owner, { ...input(sup.id, [l(it1.id, "10", "100")]), requestId: undefined, id: copy?.id, version: 1 });
    expect(fixed.ok).toBe(true);
    expect(done.purchase.status).toBe("RECEIVED");
  });

  it("a copy of a cancelled bill can be received with the same bill number", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const p = await draft(A.owner, sup.id, [l(it1.id, "2", "10")]);
    const done = await receive(A.owner, p);
    await cancelPurchase(A.owner, { id: p.id, version: done.purchase.version, reason: "qa redo" });
    const c = await copyPurchase(A.owner, { id: p.id, requestId: randomUUID() });
    const copy = c.ok ? c.data.purchase : null;
    expect((await receive(A.owner, { id: copy?.id ?? "", version: 1 })).purchase.billNo).toBe(p.billNo);
  });
});

describe("reading", () => {
  it("lists with search, status, supplier, dates, sort and pages; getPurchase returns the full bill", async () => {
    const co = await makeCompany("list");
    const s1 = await co.supplier();
    const s2 = await co.supplier();
    const it1 = await co.item();
    const a = await draft(co.owner, s1.id, [l(it1.id, "1", "100")], { billNo: "ZED-1", billDate: "2026-11-01" });
    const b = await draft(co.owner, s2.id, [l(it1.id, "1", "300")], { billNo: "ZED-2", billDate: "2026-12-01" });
    const c = await draft(co.owner, s2.id, [l(it1.id, "1", "200")], { billNo: "OTHER-3", billDate: "2026-12-02" });
    await receive(co.owner, b);
    const rows = async (f: object) => {
      const r = await listPurchases(co.admin, f);
      return r.ok ? r.data.rows.map((x) => x.billNo) : [];
    };
    expect(await rows({})).toEqual(["OTHER-3", "ZED-2", "ZED-1"]);
    expect(await rows({ sort: "oldest" })).toEqual(["ZED-1", "ZED-2", "OTHER-3"]);
    expect(await rows({ sort: "total_desc" })).toEqual(["ZED-2", "OTHER-3", "ZED-1"]);
    expect(await rows({ q: "zed" })).toEqual(["ZED-2", "ZED-1"]);
    expect(await rows({ q: "PUR/" })).toEqual(["ZED-2"]);
    expect(await rows({ q: s1.name.slice(-12) })).toEqual(["ZED-1"]);
    expect(await rows({ status: "RECEIVED" })).toEqual(["ZED-2"]);
    expect(await rows({ supplierId: s2.id })).toEqual(["OTHER-3", "ZED-2"]);
    expect(await rows({ from: "2026-11-15", to: "2026-12-01" })).toEqual(["ZED-2"]);
    expect(await rows({ status: "nonsense", page: "x" })).toHaveLength(3);
    const first = await listPurchases(co.admin, {});
    expect(first).toMatchObject({ ok: true, data: { total: 3, page: 1, pageCount: 1, can: { cancel: true } } });
    expect(first.ok && first.data.rows[0]).toMatchObject({ id: c.id, status: "DRAFT", number: null, supplierName: s2.name, total: "236" });
    expect(first.ok && first.data.rows.find((x) => x.id === a.id)?.billDate).toBe("2026-11-01");
    expect((await listPurchases(co.owner, {})).ok && (await listPurchases(co.owner, {}))).toMatchObject({ data: { can: { cancel: true } } });
    expect(await getPurchase(co.admin, b.id)).toMatchObject({ ok: true, data: { id: b.id, status: "RECEIVED", lines: [{ itemId: it1.id }], history: [{ event: "CREATED" }, { event: "RECEIVED" }] } });
    expect(code(await getPurchase(co.admin, "nope"))).toBe("NOT_FOUND");
  });

  it("supplier and item lookups return only active suppliers and buyable items", async () => {
    const co = await makeCompany("find");
    const sup = await co.supplier(GSTIN_GJ);
    await co.supplier(null, { type: "CUSTOMER" });
    await co.supplier(GSTIN_MH, { isActive: false });
    const good = await co.item({ unitId: co.piece.id });
    await co.item({ isActive: false });
    await co.item({ kindId: co.product.id });
    const svc = await searchSuppliers(co.admin, {});
    expect(svc).toMatchObject({ ok: true, data: [{ id: sup.id, name: sup.name, gstin: GSTIN_GJ, stateCode: "24", stateName: "Gujarat" }] });
    expect(await searchSuppliers(co.admin, { q: "zzz" })).toMatchObject({ ok: true, data: [] });
    const items = await searchPurchaseItems(co.admin, {});
    expect(items).toMatchObject({ ok: true, data: [{ id: good.id, unit: "Piece", wholeNumbers: true, taxRate: "18", costPrice: "0", tracksStock: true }] });
    expect(items.ok && items.data).toHaveLength(1);
  });
});

describe("supplier summary", () => {
  it("counts received bills and drafts and sums the totals; cancelled and discarded ones count nowhere", async () => {
    const sup = await A.supplier();
    const other = await A.supplier();
    const it1 = await A.item({ taxRate: "5" });
    const none = { billsReceived: 0, valueReceived: "0", lastBillDate: null, draftCount: 0 };
    expect(await getSupplierSummary(A.admin, sup.id)).toEqual({ ok: true, data: none });

    const bill = (billDate: string, rate: string, over: object = {}) => draft(A.owner, sup.id, [l(it1.id, "1", rate)], { billDate, ...over });
    await receive(A.owner, await bill("2026-11-20", "33.33")); // 33.33 + 2 x 0.83 = 34.99
    await receive(A.owner, await bill("2026-10-05", "100.10", { printedTotal: "105.50" })); // 105.10 + 0.40 round-off
    const cancelled = await receive(A.owner, await bill("2026-12-06", "999"));
    await cancelPurchase(A.owner, { id: cancelled.purchase.id, version: cancelled.purchase.version, reason: "qa summary" });
    await bill("2026-12-05", "500"); // draft
    const gone = await bill("2026-12-05", "700");
    await discardDraft(A.owner, { id: gone.id, version: gone.version });
    await receive(A.owner, await draft(A.owner, other.id, [l(it1.id, "1", "10")]));

    expect(await getSupplierSummary(A.admin, sup.id)).toEqual({
      ok: true,
      data: { billsReceived: 2, valueReceived: "140.49", lastBillDate: "2026-11-20", draftCount: 1 },
    });
  });

  it("another company's contact, or an unknown one, is NOT_FOUND", async () => {
    const sup = await A.supplier();
    for (const [ctx, id] of [[B.owner, sup.id], [A.owner, "missing"], [A.owner, ""]] as const) {
      expect(await getSupplierSummary(ctx, id)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    }
  });
});

describe("who, which company, and what can be deleted", () => {
  it("a bill made by an agent stores the agent; and the stock lines carry it", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const agent: Ctx = { ...A.owner, source: "AGENT", agentId: "qa-agent" };
    const p = await draft(agent, sup.id, [l(it1.id, "1", "10")]);
    expect(p).toMatchObject({ source: "AGENT", agentId: "qa-agent" });
    await receive(agent, p);
    expect((await movements(p.id))[0]).toMatchObject({ source: "AGENT", agentId: "qa-agent" });
  });

  it("another company can't see, change, receive, cancel, copy or use these bills, suppliers or items", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const p = await draft(A.owner, sup.id, [l(it1.id, "1", "10")]);
    expect(code(await getPurchase(B.owner, p.id))).toBe("NOT_FOUND");
    expect(code(await receivePurchase(B.owner, { id: p.id, version: 1 }))).toBe("NOT_FOUND");
    expect(code(await discardDraft(B.owner, { id: p.id, version: 1 }))).toBe("NOT_FOUND");
    expect(code(await cancelPurchase(B.owner, { id: p.id, version: 1, reason: "qa x" }))).toBe("NOT_FOUND");
    expect(code(await copyPurchase(B.owner, { id: p.id, requestId: randomUUID() }))).toBe("NOT_FOUND");
    expect(code(await savePurchaseDraft(B.owner, { ...input(sup.id, [l(it1.id, "1", "10")]), requestId: undefined, id: p.id, version: 1 }))).toBe("NOT_FOUND");
    expect(code(await savePurchaseDraft(B.owner, input(sup.id, [l(it1.id, "1", "10")])))).toBe("SUPPLIER_INVALID");
    const own = await B.supplier();
    expect(await savePurchaseDraft(B.owner, input(own.id, [l(it1.id, "1", "10")]))).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", field: "lines.0.itemId" } });
    const rows = await listPurchases(B.owner, { q: p.billNo });
    expect(rows.ok && rows.data.total).toBe(0);
    expect((await prisma.purchase.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("DRAFT");
  });

  it("a member who left, or someone who isn't one, is FORBIDDEN", async () => {
    const stranger: Ctx = { companyId: A.company.id, userId: B.owner.userId, source: "USER" };
    expect(code(await listPurchases(stranger, {}))).toBe("FORBIDDEN");
    expect(code(await savePurchaseDraft(stranger, input("x", [])))).toBe("FORBIDDEN");
  });

  it("a supplier or item that is on a bill can't be deleted, only archived", async () => {
    const co = await makeCompany("del");
    const sup = await co.supplier();
    const spare = await co.supplier();
    const used = await co.item();
    const free = await co.item();
    const p = await draft(co.owner, sup.id, [l(used.id, "1", "10")]);
    expect(await deleteContact(co.company.id, sup.id, co.owner.userId)).toEqual({ errors: ["This contact is used by purchase bills. Archive it instead."] });
    expect(await deleteItem(co.company.id, used.id, co.owner.userId)).toEqual({ errors: ["This item is on purchase bills. Archive it instead."] });
    expect(await deleteContact(co.company.id, spare.id, co.owner.userId)).toEqual({ ok: true, id: spare.id });
    expect(await deleteItem(co.company.id, free.id, co.owner.userId)).toEqual({ ok: true, id: free.id });
    expect(await prisma.contact.count({ where: { id: sup.id } })).toBe(1);
    expect(p.status).toBe("DRAFT");
  });
});

describe("bill due day", () => {
  it("a bill with no due date falls due 30 days after the bill date; its own due date wins; overdue uses the same rule", async () => {
    const sup = await A.supplier();
    const it1 = await A.item();
    const none = await draft(A.owner, sup.id, [l(it1.id, "1", "100")]);
    expect(none).toMatchObject({ dueDate: null, dueDay: "2026-12-31", overdue: false }); // a draft is never overdue
    const dated = await draft(A.owner, sup.id, [l(it1.id, "1", "100")], { dueDate: "2027-02-10" });
    expect(dated).toMatchObject({ dueDate: "2027-02-10", dueDay: "2027-02-10" });

    const got = (await receive(A.owner, none)).purchase;
    expect(got).toMatchObject({ status: "RECEIVED", dueDay: "2026-12-31", due: "118" });
    expect(got.overdue).toBe(got.dueDay < todayIst());
  });
});

describe("closed GST month", () => {
  it("warns on cancelling a bill dated in a closed month, and still allows it", async () => {
    const it1 = await A.item();
    const sup = await A.supplier();
    const { purchase } = await receive(A.owner, await draft(A.owner, sup.id, [l(it1.id, "1", "100")], { billDate: "2025-11-01" }));
    const r = await cancelPurchase(A.owner, { id: purchase.id, version: purchase.version, reason: "qa old bill" });
    expect(r).toMatchObject({ ok: true, data: { purchase: { status: "CANCELLED" }, warning: expect.stringContaining("GST month closed") } });
  });
});
