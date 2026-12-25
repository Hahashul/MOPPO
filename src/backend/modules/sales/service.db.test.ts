import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { deleteContact } from "@/backend/modules/contacts/service";
import { deleteItem } from "@/backend/modules/items/service";
import { checkBalances, getItemLedger, postAdjustment } from "@/backend/modules/stock/service";
import { recordPayment, removeAllocation } from "@/backend/modules/payments/service";
import { getCompanyProfile, updateCompanyProfile } from "@/backend/modules/company/service";
import type { SaleView, SaveDraftInput } from "./schema";
import {
  amendInvoice,
  cancelInvoice,
  discardSaleDraft,
  getSale,
  issueInvoice,
  listSales,
  previewAmend,
  previewIssue,
  saveSaleDraft,
  searchCustomers,
  searchSellableItems,
} from "./service";

// Runs against the Neon test branch only (test/db-setup.ts). Invoices and stock
// lines can't be deleted, so each run makes its own QA companies and leaves them there.

const tag = `qa${Date.now()}`;
const GSTIN_MH = "27AAAAA0000A1Z5"; // made-up, valid format
const GSTIN_GJ = "24AAAAA0000A1Z5";
type Registration = "REGULAR" | "COMPOSITION" | "UNREGISTERED" | null;

async function makeCompany(label: string, registration: Registration = "REGULAR", settings?: object) {
  const company = await prisma.company.create({
    data: {
      name: `QA ${label} ${tag}`,
      ...(settings ? { settings } : {}),
      ...(registration ? { gstRegistration: registration, stateCode: "27", taxId: registration === "UNREGISTERED" ? null : GSTIN_MH } : {}),
    },
  });
  const member = async (who: string, role: "OWNER" | "ADMIN" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${who}`, email: `${tag}-${label}-${who}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role } });
    return { companyId: company.id, userId: user.id, source: "USER" };
  };
  await prisma.warehouse.create({ data: { companyId: company.id, name: "Main Store", isDefault: true } });
  const kind = (name: string, over: { tracksStock?: boolean; canSell?: boolean }) =>
    prisma.itemKind.create({ data: { companyId: company.id, name, tracksStock: over.tracksStock ?? true, canSell: over.canSell ?? true } });
  const product = await kind("Product", {});
  const service = await kind("Service", { tracksStock: false });
  const material = await kind("Material", { canSell: false });
  const piece = await prisma.unit.create({ data: { companyId: company.id, name: "Piece", wholeNumbers: true } });
  const kg = await prisma.unit.create({ data: { companyId: company.id, name: "Kilogram" } });
  let n = 0;
  const item = (over: { kindId?: string; unitId?: string; taxRate?: string; salePrice?: string; isActive?: boolean } = {}) =>
    prisma.item.create({
      data: {
        companyId: company.id, kindId: over.kindId ?? product.id, unitId: over.unitId ?? piece.id,
        unit: (over.unitId ?? piece.id) === piece.id ? "Piece" : "Kilogram", sku: `QA-${label}-${++n}`, name: `QA ${label} item ${n}`,
        hsn: "9405", taxRate: over.taxRate ?? "18", salePrice: over.salePrice ?? "100", isActive: over.isActive ?? true,
      },
    });
  const customer = (taxId: string | null = GSTIN_MH, over: { type?: "SUPPLIER" | "BOTH" | "CUSTOMER"; isActive?: boolean; state?: string } = {}) =>
    prisma.contact.create({
      data: {
        companyId: company.id, type: over.type ?? "CUSTOMER", name: `QA customer ${tag} ${++n}`, taxId, isActive: over.isActive ?? true,
        ...(over.state ? { address: { line1: "1 QA Road", city: "Qaville", state: over.state, pincode: "400001" } } : {}),
      },
    });
  return {
    company, item, customer, product, service, material, piece, kg,
    owner: await member("owner", "OWNER"), admin: await member("admin", "ADMIN"), staff: await member("staff", "STAFF"),
  };
}
type Co = Awaited<ReturnType<typeof makeCompany>>;

let A: Co; // Regular, Maharashtra, prefix QA
let B: Co; // another company
let C: Co; // Composition
let U: Co; // Not registered
let N: Co; // no GST details yet
beforeAll(async () => {
  [A, B, C, U, N] = [
    await makeCompany("a", "REGULAR", { invoicePrefix: "qa", invoiceFooter: "Thank you" }),
    await makeCompany("b"),
    await makeCompany("c", "COMPOSITION"),
    await makeCompany("u", "UNREGISTERED"),
    await makeCompany("n", null),
  ];
});

afterEach(async () => {
  for (const co of [A, B, C, U, N]) expect(await checkBalances(co.company.id)).toEqual([]);
});

const l = (itemId: string, quantity: string, over: object = {}) => ({ itemId, quantity, ...over });
const input = (contactId: string, lines: SaveDraftInput["lines"], over: Partial<SaveDraftInput> = {}): SaveDraftInput => ({
  contactId, invoiceDate: "2026-12-01", lines, requestId: randomUUID(), note: "", ...over,
});
async function draft(ctx: Ctx, contactId: string, lines: SaveDraftInput["lines"], over: Partial<SaveDraftInput> = {}): Promise<SaleView> {
  const r = await saveSaleDraft(ctx, input(contactId, lines, over));
  if (!r.ok || !r.data.sale) throw new Error(r.ok ? "no sale" : `${r.error.code}: ${r.error.message}`);
  return r.data.sale;
}
async function issue(ctx: Ctx, s: { id: string; version: number }) {
  const r = await issueInvoice(ctx, { id: s.id, version: s.version });
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
}
const stockIn = (ctx: Ctx, itemId: string, quantity: string) =>
  postAdjustment(ctx, { itemId, direction: "IN", quantity, note: "qa start", requestId: randomUUID() });
const onHand = async (itemId: string) => (await prisma.stockBalance.findFirst({ where: { itemId } }))?.quantity.toString() ?? "0";
const movements = (saleId: string) => prisma.stockMovement.findMany({ where: { refId: saleId }, orderBy: { idempotencyKey: "asc" } });
const audits = (companyId: string, entityId: string, action?: string) =>
  prisma.auditLog.count({ where: { companyId, entity: "Sale", entityId, ...(action ? { action } : {}) } });
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "OK" : r.error?.code);

/** A stocked item and an issued invoice of `qty` of it. */
async function issued(co: Co, qty = "2", stock = "10") {
  const it = await co.item();
  await stockIn(co.owner, it.id, stock);
  const cu = await co.customer();
  const s = await draft(co.owner, cu.id, [l(it.id, qty)]);
  return { it, cu, sale: (await issue(co.owner, s)).sale };
}

// The fixtures are dated December 2026: pin "today" so their GST month stays open.
vi.setSystemTime(new Date("2026-12-25T06:00:00Z"));

describe("saving a draft", () => {
  it("defaults price and rate from the item, works out GST, takes no number and moves no stock", async () => {
    const it1 = await A.item({ salePrice: "100" });
    const cu = await A.customer();
    const s = await draft(A.owner, cu.id, [l(it1.id, "10"), l(it1.id, "3", { unitPrice: "33.33", taxRate: "5" })], { note: "qa note" });
    expect(s).toMatchObject({
      status: "DRAFT", number: null, version: 1, supplyType: "INTRA", supplyTypeKnown: true, billOfSupply: false, note: "qa note", source: "USER",
      buyer: { contactId: cu.id, gstin: GSTIN_MH, stateCode: "27", stateName: "Maharashtra" },
      can: { edit: true, issue: true, discard: true, amend: false, cancel: false, print: false },
      totals: { subtotal: "1099.99", cgst: "92.5", sgst: "92.5", igst: "0", total: "1284.99" },
    });
    expect(s.lines[0]).toMatchObject({ lineNo: 1, itemName: it1.name, hsn: "9405", unitPrice: "100", taxRate: "18", taxableAmount: "1000", lineTotal: "1180" });
    expect(await movements(s.id)).toEqual([]);
    expect(await audits(A.company.id, s.id, "CREATE")).toBe(1);
  });

  it("other state gives IGST; the GSTIN decides over a chosen state; the address state is the fallback", async () => {
    const it1 = await A.item();
    const gj = await A.customer(GSTIN_GJ);
    expect(await draft(A.owner, gj.id, [l(it1.id, "10")], { buyerStateCode: "27" })).toMatchObject({
      supplyType: "INTER", totals: { cgst: "0", sgst: "0", igst: "180", total: "1180" }, buyer: { stateCode: "24" },
    });
    const addr = await A.customer(null, { state: "Gujarat" });
    expect(await draft(A.owner, addr.id, [l(it1.id, "10")])).toMatchObject({ supplyType: "INTER", buyer: { stateCode: "24" } });
    const none = await A.customer(null);
    expect(await draft(A.owner, none.id, [l(it1.id, "10")], { buyerStateCode: "29" })).toMatchObject({ supplyType: "INTER", supplyTypeKnown: true });
  });

  it("no buyer state: provisional supply, issue refuses with BUYER_STATE_REQUIRED", async () => {
    const it1 = await A.item();
    await stockIn(A.owner, it1.id, "5");
    const none = await A.customer(null);
    const s = await draft(A.owner, none.id, [l(it1.id, "1")]);
    expect(s.supplyTypeKnown).toBe(false);
    expect(code(await issueInvoice(A.owner, { id: s.id, version: s.version }))).toBe("BUYER_STATE_REQUIRED");
    const fixed = await draft(A.owner, none.id, [l(it1.id, "1")], { id: s.id, version: s.version, buyerStateCode: "27" });
    expect(fixed).toMatchObject({ version: 2, supplyTypeKnown: true });
  });

  it("composition and unregistered sellers make a bill of supply with no tax", async () => {
    for (const co of [C, U]) {
      const it1 = await co.item();
      const cu = await co.customer(GSTIN_GJ);
      const s = await draft(co.owner, cu.id, [l(it1.id, "10")]);
      expect(s).toMatchObject({ supplyType: "NONE", billOfSupply: true, totals: { cgst: "0", sgst: "0", igst: "0", total: "1000" } });
      expect(s.billOfSupplyStatement).toBeTruthy();
    }
  });

  it("a retry with the same requestId returns the same draft; same values change nothing; an old version is STALE", async () => {
    const it1 = await A.item();
    const cu = await A.customer();
    const body = input(cu.id, [l(it1.id, "1")]);
    const first = await saveSaleDraft(A.owner, body);
    const again = await saveSaleDraft(A.owner, body);
    expect(first.ok && again.ok && again.data.replayed && again.data.sale?.id === first.data.sale?.id).toBe(true);
    const sale = first.ok ? (first.data.sale as SaleView) : (null as never);
    const same = await saveSaleDraft(A.owner, { ...body, id: sale.id, version: 1, requestId: undefined });
    expect(same).toMatchObject({ ok: true, data: { changed: false } });
    const edit = await saveSaleDraft(A.owner, { ...body, id: sale.id, version: 1, requestId: undefined, lines: [l(it1.id, "2")] });
    expect(edit).toMatchObject({ ok: true, data: { changed: true, sale: { version: 2 } } });
    expect(code(await saveSaleDraft(A.owner, { ...body, id: sale.id, version: 1, requestId: undefined, lines: [l(it1.id, "3")] }))).toBe("STALE");
  });

  it("refuses an unsellable item, archived item, fractions of a piece, archived or supplier-only customer", async () => {
    const cu = await A.customer();
    const raw = await A.item({ kindId: A.material.id });
    const gone = await A.item({ isActive: false });
    const ok = await A.item();
    expect(await saveSaleDraft(A.owner, input(cu.id, [l(raw.id, "1")]))).toMatchObject({ ok: false, error: { code: "NOT_SELLABLE", field: "lines.0.itemId" } });
    expect(code(await saveSaleDraft(A.owner, input(cu.id, [l(gone.id, "1")])))).toBe("ITEM_ARCHIVED");
    expect(await saveSaleDraft(A.owner, input(cu.id, [l(ok.id, "1.5")]))).toMatchObject({ ok: false, error: { code: "WHOLE_NUMBER_REQUIRED", field: "lines.0.quantity" } });
    const arch = await A.customer(GSTIN_MH, { isActive: false });
    expect(code(await saveSaleDraft(A.owner, input(arch.id, [l(ok.id, "1")])))).toBe("CONTACT_ARCHIVED");
    const sup = await A.customer(GSTIN_MH, { type: "SUPPLIER" });
    expect(code(await saveSaleDraft(A.owner, input(sup.id, [l(ok.id, "1")])))).toBe("CONTACT_NOT_FOUND");
  });

  it("dryRun gives a preview and writes nothing", async () => {
    const it1 = await A.item();
    const cu = await A.customer(GSTIN_GJ);
    const before = await prisma.sale.count({ where: { companyId: A.company.id } });
    const r = await saveSaleDraft(A.owner, { lines: [l(it1.id, "10")], contactId: cu.id, dryRun: true } as SaveDraftInput);
    expect(r).toMatchObject({ ok: true, data: { sale: null, preview: { supplyType: "INTER", totals: { igst: "180", total: "1180" } } } });
    expect(await prisma.sale.count({ where: { companyId: A.company.id } })).toBe(before);
  });
});

describe("issuing", () => {
  it("posts stock out, freezes the seller, takes the number, audits; services move no stock; a replay changes nothing", async () => {
    const it1 = await A.item();
    const svc = await A.item({ kindId: A.service.id });
    await stockIn(A.owner, it1.id, "10");
    const cu = await A.customer();
    const s = await draft(A.staff, cu.id, [l(it1.id, "4"), l(svc.id, "1")]);
    const dry = await issueInvoice(A.staff, { id: s.id, version: s.version, dryRun: true });
    expect(dry.ok && dry.data.sale.status).toBe("DRAFT");
    expect(await onHand(it1.id)).toBe("10");

    const done = await issue(A.staff, s);
    expect(done.sale).toMatchObject({
      status: "ISSUED", version: 2, seller: { gstin: GSTIN_MH, stateCode: "27", registration: "REGULAR", footer: "Thank you" },
      can: { edit: false, amend: true, cancel: false, print: true },
    });
    expect(done.sale.number).toMatch(/^QA\/2026-27\/\d{4}$/);
    expect(await onHand(it1.id)).toBe("6");
    expect((await movements(s.id)).map((m) => [m.itemId, m.quantity.toString(), m.type])).toEqual([[it1.id, "-4", "SALE_OUT"]]);
    expect(await audits(A.company.id, s.id, "ISSUE")).toBe(1);

    const again = await issueInvoice(A.staff, { id: s.id, version: s.version });
    expect(again).toMatchObject({ ok: true, data: { replayed: true } });
    expect(await onHand(it1.id)).toBe("6");
  });

  it("numbers run on without gaps, even after a refused issue", async () => {
    const it1 = await A.item();
    await stockIn(A.owner, it1.id, "2");
    const cu = await A.customer();
    const a = await draft(A.owner, cu.id, [l(it1.id, "1")]);
    const big = await draft(A.owner, cu.id, [l(it1.id, "50")]);
    const b = await draft(A.owner, cu.id, [l(it1.id, "1")]);
    const n = (x: SaleView) => Number(x.number?.split("/").pop());
    const first = (await issue(A.owner, a)).sale;
    expect(code(await issueInvoice(A.owner, { id: big.id, version: big.version }))).toBe("INSUFFICIENT_STOCK");
    const second = (await issue(A.owner, b)).sale;
    expect(n(second)).toBe(n(first) + 1);
    expect((await prisma.sale.findUniqueOrThrow({ where: { id: big.id } })).number).toBeNull();
  });

  it("a shortage refuses the whole invoice naming every short item, takes no number and matches the preview", async () => {
    const x = await A.item();
    const y = await A.item();
    const z = await A.item();
    await stockIn(A.owner, x.id, "1");
    await stockIn(A.owner, y.id, "5");
    await stockIn(A.owner, z.id, "1");
    const cu = await A.customer();
    const s = await draft(A.owner, cu.id, [l(x.id, "3"), l(y.id, "2"), l(z.id, "1"), l(z.id, "2")]);
    const r = await issueInvoice(A.owner, { id: s.id, version: s.version });
    expect(r).toMatchObject({ ok: false, error: { code: "INSUFFICIENT_STOCK" } });
    expect(!r.ok && Object.keys(r.error.details ?? {}).sort()).toEqual(["lines.0.quantity", "lines.2.quantity"]);
    expect(!r.ok && r.error.message).toContain(x.name);
    expect(!r.ok && r.error.message).toContain(z.name);
    const p = await previewIssue(A.owner, { id: s.id });
    expect(p).toMatchObject({ ok: true, data: { ok: false } });
    expect(p.ok && p.data.shortages.map((q) => [q.itemId, q.shortBy])).toEqual([[x.id, "2"], [z.id, "2"]]);
    expect(await onHand(x.id)).toBe("1");
    expect((await prisma.sale.findUniqueOrThrow({ where: { id: s.id } })).status).toBe("DRAFT");
    expect((await getSale(A.owner, s.id)).ok).toBe(true);
  });

  it("two parallel issues of one draft issue once", async () => {
    const it1 = await A.item();
    await stockIn(A.owner, it1.id, "10");
    const cu = await A.customer();
    const s = await draft(A.owner, cu.id, [l(it1.id, "4")]);
    const rs = await Promise.all([issueInvoice(A.owner, { id: s.id, version: s.version }), issueInvoice(A.staff, { id: s.id, version: s.version })]);
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(rs.filter((r) => r.ok && r.data.replayed).length).toBe(1);
    expect(await onHand(it1.id)).toBe("6");
    expect(await movements(s.id)).toHaveLength(1);
  });

  it("two parallel sales of the last unit: one wins, nothing goes negative", async () => {
    const it1 = await A.item();
    await stockIn(A.owner, it1.id, "1");
    const cu = await A.customer();
    const [s1, s2] = [await draft(A.owner, cu.id, [l(it1.id, "1")]), await draft(A.owner, cu.id, [l(it1.id, "1")])];
    const rs = await Promise.all([issueInvoice(A.owner, { id: s1.id, version: s1.version }), issueInvoice(A.staff, { id: s2.id, version: s2.version })]);
    expect(rs.map(code).sort()).toEqual(["INSUFFICIENT_STOCK", "OK"]);
    expect(await onHand(it1.id)).toBe("0");
  });

  it("needs a complete company profile and an active customer; a stale version is refused", async () => {
    const it1 = await N.item();
    const cu = await N.customer();
    const s = await draft(N.owner, cu.id, [l(it1.id, "1")]);
    expect(code(await issueInvoice(N.owner, { id: s.id, version: s.version }))).toBe("COMPANY_PROFILE_MISSING");
    const it2 = await A.item();
    await stockIn(A.owner, it2.id, "5");
    const cu2 = await A.customer();
    const d = await draft(A.owner, cu2.id, [l(it2.id, "1")]);
    expect(code(await issueInvoice(A.owner, { id: d.id, version: 9 }))).toBe("STALE");
    await prisma.contact.update({ where: { id: cu2.id }, data: { isActive: false } });
    expect(code(await issueInvoice(A.owner, { id: d.id, version: d.version }))).toBe("CONTACT_ARCHIVED");
  });

  it("bill of supply is issued with no tax and the composition statement", async () => {
    const it1 = await C.item();
    await stockIn(C.owner, it1.id, "3");
    const cu = await C.customer(GSTIN_GJ);
    const s = await draft(C.owner, cu.id, [l(it1.id, "2")]);
    const done = (await issue(C.owner, s)).sale;
    expect(done).toMatchObject({ supplyType: "NONE", billOfSupply: true, totals: { total: "200", igst: "0" } });
    expect(done.billOfSupplyStatement).toContain("Composition");
    expect(done.number).toMatch(/^INV\/2026-27\//);
  });

  it("discard: any member, no number, no stock, replay is a no-op, cannot discard an issued invoice", async () => {
    const { it, cu, sale } = await issued(A);
    const d = await draft(A.staff, cu.id, [l(it.id, "1")]);
    const r = await discardSaleDraft(A.staff, { id: d.id, version: d.version });
    expect(r).toMatchObject({ ok: true, data: { replayed: false, sale: { status: "CANCELLED", number: null } } });
    expect(await discardSaleDraft(A.staff, { id: d.id, version: d.version })).toMatchObject({ ok: true, data: { replayed: true } });
    expect(code(await discardSaleDraft(A.staff, { id: sale.id, version: sale.version }))).toBe("NOT_DRAFT");
    expect(await audits(A.company.id, d.id, "DISCARD")).toBe(1);
  });
});

describe("cancelling", () => {
  it("puts the stock back, keeps the number, owner/admin only, reason needed, replay is a no-op", async () => {
    const { it, sale } = await issued(A, "4", "10");
    expect(await onHand(it.id)).toBe("6");
    expect(code(await cancelInvoice(A.staff, { id: sale.id, version: sale.version, reason: "qa wrong" }))).toBe("FORBIDDEN");
    expect(code(await cancelInvoice(A.owner, { id: sale.id, version: sale.version, reason: "" }))).toBe("REASON_REQUIRED");
    const dry = await cancelInvoice(A.owner, { id: sale.id, version: sale.version, reason: "", dryRun: true });
    expect(dry).toMatchObject({ ok: true, data: { stock: [{ itemId: it.id, quantity: "4", onHandAfter: "10" }] } });
    expect(await onHand(it.id)).toBe("6");
    const r = await cancelInvoice(A.admin, { id: sale.id, version: sale.version, reason: "qa wrong party" });
    expect(r).toMatchObject({ ok: true, data: { replayed: false, sale: { status: "CANCELLED", number: sale.number, cancelReason: "qa wrong party" } } });
    expect(await onHand(it.id)).toBe("10");
    expect(await cancelInvoice(A.admin, { id: sale.id, version: sale.version, reason: "qa wrong party" })).toMatchObject({ ok: true, data: { replayed: true } });
    expect(await onHand(it.id)).toBe("10");
    expect(await audits(A.company.id, sale.id, "CANCEL")).toBe(1);
    expect(code(await issueInvoice(A.owner, { id: sale.id, version: sale.version }))).toBe("NOT_DRAFT");
    expect(code(await amendInvoice(A.owner, { id: sale.id, version: sale.version, reason: "qa x", contactId: sale.buyer.contactId, lines: [] }))).toBe("SALE_CANCELLED");
  });

  it("a draft cannot be cancelled (NOT_ISSUED)", async () => {
    const it1 = await A.item();
    const cu = await A.customer();
    const s = await draft(A.owner, cu.id, [l(it1.id, "1")]);
    expect(code(await cancelInvoice(A.owner, { id: s.id, version: s.version, reason: "qa nope" }))).toBe("NOT_ISSUED");
  });
});

describe("editing an issued invoice", () => {
  const amend = (ctx: Ctx, s: SaleView, lines: SaveDraftInput["lines"], over: object = {}) =>
    amendInvoice(ctx, { id: s.id, version: s.version, reason: "qa fix", contactId: s.buyer.contactId, note: "", lines, ...over } as never);

  it("lower and higher quantity move only the difference, keep number and date, bump version, write an AMEND audit with the reason", async () => {
    const { it, sale } = await issued(A, "4", "10");
    const r = await amend(A.staff, sale, [l(it.id, "6")], { reason: "qa customer asked for more" });
    expect(r).toMatchObject({ ok: true, data: { sale: { status: "ISSUED", number: sale.number, invoiceDate: sale.invoiceDate, version: sale.version + 1, amended: { count: 1, reason: "qa customer asked for more" } } } });
    expect(r.ok && r.data.sale.totals.total).toBe("708");
    expect(await onHand(it.id)).toBe("4");
    const down = await amend(A.staff, r.ok ? r.data.sale : (null as never), [l(it.id, "1")]);
    expect(down.ok && down.data.sale.version).toBe(sale.version + 2);
    expect(await onHand(it.id)).toBe("9");
    expect(await audits(A.company.id, sale.id, "AMEND")).toBe(2);
    const log = await prisma.auditLog.findFirst({ where: { entityId: sale.id, action: "AMEND" }, orderBy: { createdAt: "asc" } });
    expect(log).toMatchObject({ newValue: { reason: "qa customer asked for more", number: sale.number }, oldValue: { total: "472" } });
  });

  it("beyond stock is refused naming every short item and changes nothing; stock coming back counts", async () => {
    const x = await A.item();
    const y = await A.item();
    await stockIn(A.owner, x.id, "5");
    await stockIn(A.owner, y.id, "5");
    const cu = await A.customer();
    const sale = (await issue(A.owner, await draft(A.owner, cu.id, [l(x.id, "3"), l(y.id, "3")]))).sale; // 2 and 2 left
    const r = await amend(A.owner, sale, [l(x.id, "9"), l(y.id, "9")]);
    expect(r).toMatchObject({ ok: false, error: { code: "INSUFFICIENT_STOCK" } });
    expect(!r.ok && r.error.message).toContain(x.name);
    expect(!r.ok && r.error.message).toContain(y.name);
    expect(await onHand(x.id)).toBe("2");
    expect((await prisma.sale.findUniqueOrThrow({ where: { id: sale.id } })).version).toBe(sale.version);
    const pv = await previewAmend(A.owner, { id: sale.id, version: sale.version, reason: "", contactId: cu.id, note: "", lines: [l(x.id, "9"), l(y.id, "5")] });
    expect(pv.ok && pv.data.shortages.map((q) => q.itemId)).toEqual([x.id]);
    expect(await amend(A.owner, sale, [l(x.id, "5"), l(y.id, "5")])).toMatchObject({ ok: true }); // exactly all of it
    expect(await onHand(x.id)).toBe("0");
  });

  it("changing the buyer to another state re-splits the tax as IGST; the buyer snapshot stays when the contact is the same", async () => {
    const { it, sale, cu } = await issued(A, "1", "5");
    expect(sale.totals).toMatchObject({ cgst: "9", sgst: "9", igst: "0" });
    await prisma.contact.update({ where: { id: cu.id }, data: { name: "QA renamed" } });
    const same = await amend(A.owner, sale, [l(it.id, "2")]);
    expect(same.ok && same.data.sale.buyer.name).toBe(sale.buyer.name);
    const gj = await A.customer(GSTIN_GJ);
    const moved = await amend(A.owner, same.ok ? same.data.sale : (null as never), [l(it.id, "2")], { contactId: gj.id });
    expect(moved).toMatchObject({ ok: true, data: { sale: { supplyType: "INTER", totals: { cgst: "0", sgst: "0", igst: "36" } } } });
  });

  it("refuses no change, a missing reason, a stale version and a draft; a preview needs no reason", async () => {
    const { it, sale } = await issued(A, "2", "5");
    expect(code(await amend(A.owner, sale, [l(it.id, "2")]))).toBe("NO_CHANGE");
    expect(code(await amend(A.owner, sale, [l(it.id, "3")], { reason: "" }))).toBe("AMEND_REASON_REQUIRED");
    expect(code(await amend(A.owner, { ...sale, version: 1 }, [l(it.id, "3")]))).toBe("STALE");
    const pv = await previewAmend(A.owner, { id: sale.id, version: sale.version, reason: "", contactId: sale.buyer.contactId, note: "", lines: [l(it.id, "3")] });
    expect(pv).toMatchObject({ ok: true, data: { ok: true, noChange: false, totalsAfter: { total: "354" }, stock: [{ itemId: it.id, needed: "1", onHandAfter: "2" }] } });
    expect(await onHand(it.id)).toBe("3");
    const d = await draft(A.owner, sale.buyer.contactId, [l(it.id, "1")]);
    expect(code(await amend(A.owner, d, [l(it.id, "2")]))).toBe("NOT_ISSUED");
  });

  it("parallel edits: one wins, the other is STALE", async () => {
    const { it, sale } = await issued(A, "2", "10");
    const rs = await Promise.all([amend(A.owner, sale, [l(it.id, "3")]), amend(A.staff, sale, [l(it.id, "4")])]);
    expect(rs.map(code).sort()).toEqual(["OK", "STALE"]);
    expect(["7", "6"]).toContain(await onHand(it.id));
  });

  it("two edits then a cancel put the stock back to where it started", async () => {
    const { it, sale } = await issued(A, "2", "10");
    const a1 = await amend(A.owner, sale, [l(it.id, "5")]);
    const a2 = await amend(A.owner, a1.ok ? a1.data.sale : (null as never), [l(it.id, "3")]);
    expect(await onHand(it.id)).toBe("7");
    const cur = a2.ok ? a2.data.sale : (null as never);
    expect(await cancelInvoice(A.owner, { id: cur.id, version: cur.version, reason: "qa cancel" })).toMatchObject({ ok: true });
    expect(await onHand(it.id)).toBe("10");
  });
});

describe("reading, lists and pickers", () => {
  it("lists by status and search; pickers show customers and sellable items with stock", async () => {
    const { it, cu, sale } = await issued(A);
    const list = await listSales(A.staff, { q: sale.number ?? "", status: "ISSUED" });
    expect(list).toMatchObject({ ok: true, data: { total: 1, rows: [{ id: sale.id, buyerName: cu.name }], can: { cancel: false } } });
    // The row carries what the list needs: badge and row menu, before and after money arrives.
    const row = async () => {
      const r = await listSales(A.owner, { q: sale.number ?? "" });
      if (!r.ok) throw new Error(r.error.code);
      return r.data.rows[0];
    };
    expect(await row()).toMatchObject({ paid: "0", due: "236", dueDay: "2026-12-31", can: { amend: true, cancel: true } });
    const pay = (amount: string) =>
      recordPayment(A.owner, {
        requestId: randomUUID(), direction: "RECEIVED", contactId: cu.id, amount, mode: "UPI", reference: "", paidOn: "2026-12-10", note: "",
        allocations: [{ documentId: sale.id, amount }], dryRun: false,
      });
    expect((await pay("100")).ok).toBe(true);
    expect(await row()).toMatchObject({ paid: "100", due: "136", can: { amend: true, cancel: false } });
    expect((await pay("136")).ok).toBe(true);
    expect(await row()).toMatchObject({ paid: "236", due: "0", overdue: false, can: { amend: false, cancel: false } });
    const cs = await searchCustomers(A.owner, { q: cu.name });
    expect(cs).toMatchObject({ ok: true, data: [{ id: cu.id, stateCode: "27" }] });
    const items = await searchSellableItems(A.owner, { q: it.name });
    expect(items).toMatchObject({ ok: true, data: [{ id: it.id, onHand: "8", salePrice: "100", taxRate: "18" }] });
    const raw = await A.item({ kindId: A.material.id });
    expect(((await searchSellableItems(A.owner, { q: raw.name })) as { data: unknown[] }).data).toEqual([]);
  });

  it("tenant isolation: another company cannot see, change or use anything", async () => {
    const { it, cu, sale } = await issued(A);
    expect(code(await getSale(B.owner, sale.id))).toBe("NOT_FOUND");
    expect(code(await issueInvoice(B.owner, { id: sale.id, version: sale.version }))).toBe("NOT_FOUND");
    expect(code(await cancelInvoice(B.owner, { id: sale.id, version: sale.version, reason: "qa steal" }))).toBe("NOT_FOUND");
    expect(code(await amendInvoice(B.owner, { id: sale.id, version: sale.version, reason: "qa steal", contactId: cu.id, lines: [l(it.id, "1")] } as never))).toBe("NOT_FOUND");
    const bItem = await B.item();
    expect(code(await saveSaleDraft(B.owner, input(cu.id, [l(bItem.id, "1")])))).toBe("CONTACT_NOT_FOUND");
    const bCu = await B.customer();
    expect(code(await saveSaleDraft(B.owner, input(bCu.id, [l(it.id, "1")])))).toBe("ITEM_NOT_FOUND");
    expect(((await listSales(B.owner, { q: cu.name })) as { data: { total: number } }).data.total).toBe(0);
  });
});

describe("delete guards", () => {
  it("an item or customer on an invoice cannot be deleted", async () => {
    const { it, cu } = await issued(A);
    const noItem = (await deleteItem(A.company.id, it.id, A.owner.userId)) as { errors?: string[] };
    expect(noItem.errors?.[0]).toContain("Archive it instead");
    const noContact = (await deleteContact(A.company.id, cu.id, A.owner.userId)) as { errors?: string[] };
    expect(noContact.errors?.[0]).toContain("sales invoices");
  });
});

describe("due date", () => {
  it("is optional and saved on a draft; blank clears it; a due date before the invoice date is refused", async () => {
    const it1 = await A.item();
    const cu = await A.customer();
    const none = await draft(A.owner, cu.id, [l(it1.id, "1")]);
    expect(none).toMatchObject({ dueDate: null, dueDay: "2026-12-31" });
    const dated = await draft(A.owner, cu.id, [l(it1.id, "1")], { dueDate: "2026-12-20" });
    expect(dated).toMatchObject({ dueDate: "2026-12-20", dueDay: "2026-12-20" });
    expect(code(await saveSaleDraft(A.owner, input(cu.id, [l(it1.id, "1")], { dueDate: "2026-11-30" })))).toBe("DUE_BEFORE_INVOICE");
    expect(code(await saveSaleDraft(A.owner, input(cu.id, [l(it1.id, "1")], { dueDate: "2026-12-1" })))).toBe("INVALID_INPUT");

    // Moving the invoice date past the saved due date is refused too; nothing is saved.
    const late = await saveSaleDraft(A.owner, { ...input(cu.id, [l(it1.id, "1")], { invoiceDate: "2026-12-25" }), id: dated.id, version: dated.version });
    expect(code(late)).toBe("DUE_BEFORE_INVOICE");

    // A save that does not send a due date keeps the saved one; "" clears it.
    const kept = await saveSaleDraft(A.owner, { ...input(cu.id, [l(it1.id, "2")]), id: dated.id, version: dated.version });
    expect(kept).toMatchObject({ ok: true, data: { sale: { dueDate: "2026-12-20", version: dated.version + 1 } } });
    const cleared = await saveSaleDraft(A.owner, { ...input(cu.id, [l(it1.id, "2")], { dueDate: "" }), id: dated.id, version: dated.version + 1 });
    expect(cleared).toMatchObject({ ok: true, data: { sale: { dueDate: null, dueDay: "2026-12-31" } } });
  });

  it("an issued invoice keeps its due date through an edit; an edit can set a new one; a due date before the invoice date is refused", async () => {
    const it1 = await A.item();
    await stockIn(A.owner, it1.id, "10");
    const cu = await A.customer();
    const s = await draft(A.owner, cu.id, [l(it1.id, "2")], { dueDate: "2026-12-20" });
    const sale = (await issue(A.owner, s)).sale;
    expect(sale).toMatchObject({ dueDate: "2026-12-20", dueDay: "2026-12-20" }); // overdue depends on today: unit tests cover it

    const kept = await amendInvoice(A.owner, { id: sale.id, version: sale.version, reason: "qa qty", contactId: sale.buyer.contactId, note: "", lines: [l(it1.id, "3")] } as never);
    expect(kept).toMatchObject({ ok: true, data: { sale: { dueDate: "2026-12-20", version: sale.version + 1 } } });
    const v2 = kept.ok ? kept.data.sale : sale;

    const moved = await amendInvoice(A.owner, { id: sale.id, version: v2.version, reason: "qa due", contactId: v2.buyer.contactId, note: "", lines: [l(it1.id, "3")], dueDate: "2027-01-15" } as never);
    expect(moved).toMatchObject({ ok: true, data: { sale: { dueDate: "2027-01-15", dueDay: "2027-01-15" } } });
    const v3 = moved.ok ? moved.data.sale : v2;

    const early = await amendInvoice(A.owner, { id: sale.id, version: v3.version, reason: "qa early", contactId: v3.buyer.contactId, note: "", lines: [l(it1.id, "3")], dueDate: "2026-11-30" } as never);
    expect(code(early)).toBe("DUE_BEFORE_INVOICE");
  });
});

describe("paid invoice lock", () => {
  const receive = (contactId: string, amount: string, documentId?: string) =>
    recordPayment(A.owner, {
      requestId: randomUUID(), direction: "RECEIVED", contactId, amount, mode: "UPI", reference: "", paidOn: "2026-12-10", note: "",
      allocations: documentId ? [{ documentId, amount }] : [], dryRun: false,
    });

  it("partly paid: edit stays open, cancel refused; fully paid: edit and cancel refused; removing the payments lifts the lock", async () => {
    const { it: item, sale } = await issued(A, "4", "10"); // total 472
    const id = sale.id;
    const now = async () => {
      const r = await getSale(A.owner, id);
      if (!r.ok) throw new Error(r.error.code);
      return r.data;
    };
    const edit = (v: SaleView, qty: string) =>
      amendInvoice(A.owner, { id: v.id, version: v.version, reason: "qa lock", contactId: v.buyer.contactId, note: "", lines: [l(item.id, qty)] } as never);

    // Unpaid: everything open.
    expect(sale.can).toMatchObject({ amend: true, cancel: true });

    // Partly paid (100 of 472): edit allowed, cancel refused.
    expect((await receive(sale.buyer.contactId, "100", id)).ok).toBe(true);
    let v = await now();
    expect(v).toMatchObject({ paid: "100", due: "372", can: { amend: true, cancel: false } });
    expect(code(await cancelInvoice(A.owner, { id, version: v.version, reason: "qa wrong" }))).toBe("HAS_PAYMENTS");
    const partEdit = await edit(v, "3"); // total 354, still above the 100 paid
    expect(partEdit.ok).toBe(true);

    // Fully paid (354 of 354): edit and cancel refused, preview too.
    expect((await receive(sale.buyer.contactId, "254", id)).ok).toBe(true);
    v = await now();
    expect(v).toMatchObject({ due: "0", can: { amend: false, cancel: false } });
    expect(code(await edit(v, "2"))).toBe("FULLY_PAID");
    expect(code(await previewAmend(A.owner, { id, version: v.version, reason: "", contactId: v.buyer.contactId, note: "", lines: [l(item.id, "2")] } as never))).toBe("FULLY_PAID");
    expect(code(await cancelInvoice(A.owner, { id, version: v.version, reason: "qa wrong" }))).toBe("HAS_PAYMENTS");

    // Payments taken off: the lock lifts and the invoice can be edited and cancelled again.
    const allocations = await prisma.paymentAllocation.findMany({ where: { saleId: id, removedAt: null } });
    expect(allocations).toHaveLength(2);
    for (const a of allocations) {
      const p = await prisma.payment.findUniqueOrThrow({ where: { id: a.paymentId! } });
      const r = await removeAllocation(A.owner, { id: a.paymentId!, allocationId: a.id, version: p.version, reason: "qa wrong" });
      expect(r.ok).toBe(true);
    }
    v = await now();
    expect(v).toMatchObject({ paid: "0", can: { amend: true, cancel: true } });
    const after = await edit(v, "2");
    expect(after.ok).toBe(true);
    const v4 = await now();
    expect((await cancelInvoice(A.owner, { id, version: v4.version, reason: "qa cancel after removal" })).ok).toBe(true);
  });
});

describe("invoice number limit", () => {
  it("the 10,000th invoice of a year is refused with a 3-letter prefix (sequence kept); a 2-letter prefix still fits and carries on", async () => {
    const P = await makeCompany("p", "REGULAR", { invoicePrefix: "QAB" });
    const Q = await makeCompany("q", "REGULAR", { invoicePrefix: "QA" });
    for (const co of [P, Q]) {
      await prisma.numberSequence.create({ data: { companyId: co.company.id, docType: "SALE", period: "2026-27", next: 10000 } });
    }

    const itP = await P.item();
    await stockIn(P.owner, itP.id, "10");
    const cuP = await P.customer();
    const sP = await draft(P.owner, cuP.id, [l(itP.id, "1")]);
    const refused = await issueInvoice(P.owner, { id: sP.id, version: sP.version });
    expect(refused).toMatchObject({ ok: false, error: { code: "NUMBER_LIMIT", message: expect.stringContaining("2-letter invoice prefix") } });
    expect((await getSale(P.owner, sP.id))).toMatchObject({ ok: true, data: { status: "DRAFT", number: null } });
    expect((await prisma.numberSequence.findFirstOrThrow({ where: { companyId: P.company.id } })).next).toBe(10000);

    const itQ = await Q.item();
    await stockIn(Q.owner, itQ.id, "10");
    const cuQ = await Q.customer();
    const sQ = await draft(Q.owner, cuQ.id, [l(itQ.id, "1")]);
    const issued10000 = await issue(Q.owner, sQ);
    expect(issued10000.sale.number).toBe("QA/2026-27/10000");
  });
});

describe("stock history", () => {
  it("names the invoice on the line that took the stock out", async () => {
    const { it: item, sale } = await issued(A);
    const r = await getItemLedger(A.staff, { itemId: item.id });
    expect(r.ok && r.data.lines[0]).toMatchObject({ refId: sale.id, saleNumber: sale.number, purchaseNumber: null });
    expect(r.ok && r.data.lines[1].saleNumber).toBeNull();
  });
});

describe("closed GST month", () => {
  it("refuses a staff change of the buyer's state on an issued invoice", async () => {
    const { it, sale } = await issued(A);
    const change = { id: sale.id, version: sale.version, reason: "qa state", contactId: sale.buyer.contactId, note: "", lines: [l(it.id, "2")], buyerStateCode: "29" };
    // A customer with a GSTIN keeps its state, so there is nothing to change.
    expect(code(await amendInvoice(A.staff, change as never))).toBe("NO_CHANGE");
    const bare = await A.customer(null, { state: "Maharashtra" });
    const s = await issue(A.owner, await draft(A.owner, bare.id, [l(it.id, "1")]));
    const moved = { ...change, id: s.sale.id, version: s.sale.version, contactId: bare.id, lines: [l(it.id, "1")] };
    expect(await amendInvoice(A.staff, moved as never)).toMatchObject({ ok: false, error: { code: "FORBIDDEN", field: "buyerStateCode" } });
    expect(code(await amendInvoice(A.owner, moved as never))).toBe("OK");
  });

  it("refuses issue, edit and cancel once the month is filed, and says why", async () => {
    const { it, cu, sale } = await issued(B);
    const waiting = await draft(B.owner, cu.id, [l(it.id, "1")], { invoiceDate: "2026-11-05" });
    expect(code(await issueInvoice(B.owner, { id: waiting.id, version: waiting.version }))).toBe("MONTH_CLOSED"); // closed on 10 Dec
    await prisma.company.update({ where: { id: B.company.id }, data: { settings: { gstFiledUpTo: "2026-12" } } });
    const seen = await getSale(B.owner, sale.id);
    expect(seen).toMatchObject({ ok: true, data: { closed: "GST is filed up to Dec 2026, so that month is closed.", can: { amend: false, cancel: false } } });
    expect(code(await cancelInvoice(B.owner, { id: sale.id, version: sale.version, reason: "qa closed" }))).toBe("MONTH_CLOSED");
    const edit = { id: sale.id, version: sale.version, reason: "qa closed", contactId: cu.id, note: "", lines: [l(it.id, "1")] };
    expect(code(await amendInvoice(B.owner, edit as never))).toBe("MONTH_CLOSED");
    await prisma.company.update({ where: { id: B.company.id }, data: { settings: {} } });
    expect(code(await cancelInvoice(B.owner, { id: sale.id, version: sale.version, reason: "qa open again" }))).toBe("OK");
  });

  it("saves GST filed up to for finished months only, and keeps it when a save leaves it out", async () => {
    const p = await getCompanyProfile(B.owner);
    if (!p.ok) throw new Error(p.error.code);
    const form = {
      name: p.data.name, gstRegistration: "REGULAR" as const, stateCode: "27", gstin: p.data.gstin ?? "", addressLine: p.data.addressLine ?? "",
      city: p.data.city ?? "", pincode: p.data.pincode ?? "",
    };
    const save = async (over: object) => {
      const now = await getCompanyProfile(B.owner);
      if (!now.ok) throw new Error(now.error.code);
      return updateCompanyProfile(B.owner, { ...form, updatedAt: now.data.updatedAt, ...over });
    };
    expect(await save({ gstFiledUpTo: "2026-12" })).toMatchObject({ ok: false, error: { field: "gstFiledUpTo" } });
    expect(await save({ gstFiledUpTo: "2026-11" })).toMatchObject({ ok: true, data: { profile: { gstFiledUpTo: "2026-11" } } });
    expect(await save({})).toMatchObject({ ok: true, data: { profile: { gstFiledUpTo: "2026-11" } } });
    expect(await save({ gstFiledUpTo: "" })).toMatchObject({ ok: true, data: { profile: { gstFiledUpTo: null } } });
  });
});

describe("buyer and delivery address", () => {
  const must = <T,>(r: { ok: true; data: T } | { ok: false; error: { message: string } }) => {
    if (!r.ok) throw new Error(r.error.message);
    return r.data;
  };
  const view = async (id: string) => must(await getSale(A.owner, id));
  const street = { line1: "1 QA Road", city: "Qaville", state: "Maharashtra", pincode: "400001" };

  it("freezes the address and phone on issue; a later change to the contact leaves the invoice alone", async () => {
    const it1 = await A.item({ kindId: A.service.id });
    const cu = await A.customer(GSTIN_MH, { state: "Maharashtra" });
    await prisma.contact.update({ where: { id: cu.id }, data: { phone: "9800000000" } });
    const d = await draft(A.owner, cu.id, [l(it1.id, "1")], { deliveryAddress: { line1: "QA site", city: "Surat", state: "Gujarat", pincode: "" } });
    expect(d.buyer).toMatchObject({ address: street, phone: "9800000000" });
    expect(d.warnings).toEqual(["Delivery is in another state. Check the GST with your accountant."]);
    const s = (await issue(A.owner, d)).sale;
    await prisma.contact.update({ where: { id: cu.id }, data: { phone: "9811111111", address: { ...street, city: "Moved" } } });
    const after = await view(s.id);
    expect(after.buyer).toMatchObject({ address: street, phone: "9800000000", contactPhone: "9811111111" });
    expect(after).toMatchObject({ deliveryAddress: { line1: "QA site", city: "Surat", state: "Gujarat", pincode: "" }, reverseCharge: false, supplyType: "INTRA", warnings: [] });

    // An edit keeps what was frozen, and can clear the delivery address.
    must(await amendInvoice(A.owner, { id: s.id, version: s.version, reason: "qa delivery", contactId: cu.id, deliveryAddress: null, lines: [l(it1.id, "1")] }));
    const edited = await view(s.id);
    expect(edited).toMatchObject({ deliveryAddress: null, buyer: { address: street, phone: "9800000000" } });
  });

  it("warns about a missing address, and an old invoice stays blank until it is edited", async () => {
    const it1 = await A.item({ kindId: A.service.id, salePrice: "50000" });
    const cu = await A.customer(null);
    const d = await draft(A.owner, cu.id, [l(it1.id, "1")], { buyerStateCode: "27" });
    expect(d.warnings).toEqual(["Invoices of \u20b950,000 or more need the customer's address, even without a GSTIN."]);
    const s = (await issue(A.owner, d)).sale;
    await prisma.contact.update({ where: { id: cu.id }, data: { address: street } });
    expect((await view(s.id)).buyer.address).toBeNull();
    must(await amendInvoice(A.owner, { id: s.id, version: s.version, reason: "qa add address", contactId: cu.id, lines: [l(it1.id, "1")] }));
    expect((await view(s.id)).buyer.address).toEqual(street);
  });
});

describe("list: payment state and discarded drafts", () => {
  it("says paid, part or unpaid, filters on it, and shows discarded drafts only when asked", async () => {
    const it1 = await B.item();
    await stockIn(B.owner, it1.id, "10");
    const cu = await B.customer();
    await prisma.contact.update({ where: { id: cu.id }, data: { phone: "9800000000" } });
    const make = async () => (await issue(B.owner, await draft(B.owner, cu.id, [l(it1.id, "1")], { dueDate: "2026-12-20" }))).sale;
    const [full, part, open] = [await make(), await make(), await make()];
    for (const [sale, amount] of [[full, full.totals.total], [part, "50"]] as const) {
      const paid = await recordPayment(B.owner, { requestId: randomUUID(), direction: "RECEIVED", contactId: cu.id, amount, mode: "UPI", reference: "", paidOn: "2026-12-20", note: "", allocations: [{ documentId: sale.id, amount }] });
      expect(paid.ok).toBe(true);
    }
    const gone = await draft(B.owner, cu.id, [l(it1.id, "1")]);
    expect((await discardSaleDraft(B.owner, { id: gone.id, version: gone.version })).ok).toBe(true);

    const rows = async (filter: object) => {
      const r = await listSales(B.owner, { contactId: cu.id, ...filter });
      if (!r.ok) throw new Error(r.error.code);
      return r.data.rows;
    };
    const ids = async (filter: object) => (await rows(filter)).map((r) => r.id).sort();
    expect(await ids({ payment: "paid" })).toEqual([full.id]);
    expect(await ids({ payment: "part" })).toEqual([part.id]);
    expect(await ids({ payment: "unpaid", due: "overdue" })).toEqual([open.id]);
    expect((await rows({ payment: "unpaid" }))[0]).toMatchObject({ payment: "unpaid", daysLate: 5, buyerPhone: "9800000000" });
    expect((await rows({ payment: "paid" }))[0]).toMatchObject({ payment: "paid", daysLate: 0 });
    expect(await ids({})).toEqual([full.id, part.id, open.id].sort());
    expect(await ids({ status: "CANCELLED" })).toEqual([]);
    expect(await ids({ status: "DISCARDED" })).toEqual([gone.id]);
  });
});
