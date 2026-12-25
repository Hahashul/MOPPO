import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { contactBalance } from "@/backend/modules/payments/service";
import { wipeCompany } from "@/backend/modules/company/wipe";
import { todayIst } from "@/backend/modules/payments/schema";
import { checkBalances, listStock } from "@/backend/modules/stock/service";
import { csvStream } from "./csv";
import { addDays, type ExportFile, type ReportResult } from "./schema";
import {
  exportReport, gstSummary, listAvailableReports, lowStock, payablesAgeing, productionOutput, purchaseRegister, receivablesAgeing, salesRegister, searchReportItems,
  statement, stockMovement, stockValuation,
} from "./service";

// Runs against the Neon test branch only (test/db-setup.ts). The fixture is small and
// every number below is worked out by hand beside the data. The last block builds a
// 50,000-line company for the speed test. Test data is named QA.

const tag = `qa${Date.now()}`;
const D = (s: string) => new Date(`${s}T00:00:00.000Z`);
const T = (s: string) => new Date(s);
let seq = 0;

async function makeCompany(label: string) {
  const company = await prisma.company.create({ data: { name: `QA ${label} ${tag}`, gstRegistration: "REGULAR", stateCode: "27", taxId: "27AAAAA0000A1Z5" } });
  const member = async (who: string, role: "OWNER" | "ADMIN" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${who}`, email: `${tag}-${label}-${who}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role } });
    return { companyId: company.id, userId: user.id, source: "USER" };
  };
  const wh = await prisma.warehouse.create({ data: { companyId: company.id, name: "Main Store", isDefault: true } });
  const product = await prisma.itemKind.create({ data: { companyId: company.id, name: "Product", tracksStock: true, canSell: true, canBuy: true } });
  const service = await prisma.itemKind.create({ data: { companyId: company.id, name: "Service", tracksStock: false, canSell: true } });
  const unit = await prisma.unit.create({ data: { companyId: company.id, name: "Piece", wholeNumbers: true } });
  const item = (name: string, over: { cost?: string; reorder?: string; kindId?: string } = {}) =>
    prisma.item.create({
      data: {
        companyId: company.id, kindId: over.kindId ?? product.id, unitId: unit.id, unit: "Piece", sku: `QA-${label}-${++seq}`, name: `QA ${name}`,
        hsn: "9405", taxRate: "18", salePrice: "100", costPrice: over.cost ?? "0", reorderLevel: over.reorder ?? "0",
      },
    });
  const contact = (type: "CUSTOMER" | "SUPPLIER" | "BOTH", name: string) =>
    prisma.contact.create({ data: { companyId: company.id, type, name: `QA ${name} ${tag}`, taxId: null } });
  return { company, wh, product, service, unit, item, contact, owner: await member("owner", "OWNER"), admin: await member("admin", "ADMIN"), staff: await member("staff", "STAFF") };
}
type Co = Awaited<ReturnType<typeof makeCompany>>;

type Amounts = { sub: string; cgst?: string; sgst?: string; igst?: string; total: string };
// The GST reports add up lines, so every seeded invoice has one (of a service item, which stock reports leave out).
const lineItems = new Map<string, Promise<{ id: string }>>();
const sale = async (co: Co, o: Amounts & { contactId: string; date: string; status?: "ISSUED" | "CANCELLED"; supply?: "INTRA" | "INTER" | "NONE"; name?: string; at?: string }) => {
  let item = lineItems.get(co.company.id);
  if (!item) lineItems.set(co.company.id, (item = co.item("invoice line", { kindId: co.service.id })));
  const itemId = (await item).id;
  return prisma.sale.create({
    data: {
      lines: {
        create: {
          companyId: co.company.id, lineNo: 1, itemId, itemName: "QA line", hsn: "9405", unitName: "Piece", quantity: "1", unitPrice: o.sub,
          taxRate: "18", taxableAmount: o.sub, cgst: o.cgst ?? "0", sgst: o.sgst ?? "0", igst: o.igst ?? "0", lineTotal: o.total,
        },
      },
      companyId: co.company.id, status: o.status ?? "ISSUED", number: `QA/${++seq}`, contactId: o.contactId, buyerName: o.name ?? "QA buyer", invoiceDate: D(o.date),
      supplyType: o.supply ?? "INTRA", subtotal: o.sub, cgst: o.cgst ?? "0", sgst: o.sgst ?? "0", igst: o.igst ?? "0", total: o.total, requestKey: `k${seq}`,
      createdById: co.owner.userId, issuedAt: new Date(), ...(o.at ? { createdAt: T(o.at) } : {}),
    },
  });
};

type Line = { taxable: string; cgst?: string; sgst?: string; igst?: string; noClaim?: boolean };
const purchase = (
  co: Co, o: Amounts & { supplierId: string; date: string; status?: "RECEIVED" | "CANCELLED"; supply?: "INTRA" | "INTER"; roundOff?: string; lines?: Line[]; itemId?: string },
) =>
  prisma.purchase.create({
    data: {
      companyId: co.company.id, status: o.status ?? "RECEIVED", number: `QP/${++seq}`, supplierId: o.supplierId, supplierName: "QA supplier", billNo: `B${seq}`,
      billDate: D(o.date), supplyType: o.supply ?? "INTRA", subtotal: o.sub, cgst: o.cgst ?? "0", sgst: o.sgst ?? "0", igst: o.igst ?? "0", roundOff: o.roundOff ?? "0",
      total: o.total, companyGstRegistration: "REGULAR", requestKey: `k${seq}`, createdById: co.owner.userId,
      lines: {
        create: (o.lines ?? []).map((l, i) => ({
          companyId: co.company.id, lineNo: i + 1, itemId: o.itemId!, itemName: "QA line", unitName: "Piece", quantity: "1", rate: l.taxable, taxableAmount: l.taxable, taxRate: "18",
          cgst: l.cgst ?? "0", sgst: l.sgst ?? "0", igst: l.igst ?? "0", lineTotal: l.taxable, gstNotClaimable: l.noClaim ?? false,
        })),
      },
    },
  });

const payment = async (
  co: Co,
  o: { dir: "RECEIVED" | "PAID"; contactId: string; amount: string; on: string; at?: string; allocs?: { saleId?: string; purchaseId?: string; amount: string }[] },
) => {
  const p = await prisma.payment.create({
    data: {
      companyId: co.company.id, direction: o.dir, number: `QR/${++seq}`, contactId: o.contactId, contactName: "QA contact", amount: o.amount, mode: "CASH", paidOn: D(o.on),
      requestKey: `k${seq}`, createdById: co.owner.userId, ...(o.at ? { createdAt: T(o.at) } : {}),
    },
  });
  for (const a of o.allocs ?? []) {
    await prisma.paymentAllocation.create({ data: { companyId: co.company.id, paymentId: p.id, saleId: a.saleId, purchaseId: a.purchaseId, amount: a.amount, createdById: co.owner.userId } });
  }
  return p;
};

const move = (co: Co, itemId: string, type: "PURCHASE_IN" | "SALE_OUT" | "ADJUSTMENT" | "PRODUCTION_IN", quantity: string, at: string, ref?: string) =>
  prisma.stockMovement.create({
    data: {
      companyId: co.company.id, itemId, warehouseId: co.wh.id, type, quantity, createdAt: T(at), createdById: co.owner.userId,
      ...(ref ? { refType: "production", refId: ref } : {}),
    },
  });
const balance = (co: Co, itemId: string, quantity: string) =>
  prisma.stockBalance.create({ data: { companyId: co.company.id, itemId, warehouseId: co.wh.id, quantity, lastMovementAt: new Date() } });

type Result<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
const ok = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
};
const code = (r: ReportResult<unknown>) => (r.ok ? "OK" : r.error.code);

async function csvOf(r: ReportResult<ExportFile>) {
  const f = ok(r);
  let text = "";
  for await (const chunk of csvStream(f.rows)) text += chunk;
  return { filename: f.filename, text };
}

// ---------- Fixture ----------

const MAY = { from: "2026-04-01", to: "2026-05-31" };
let G: Co; // registers and GST
let L: Co; // ageing and statements
let T7: Co; // stock and production
let M: Co; // another company, to prove nothing leaks
const g: Record<string, { id: string; number: string | null; total: Prisma.Decimal }> = {};
let gx: { id: string };
const gp: Record<string, { id: string }> = {};
const l: Record<string, { id: string }> = {};
const t: Record<string, { id: string }> = {};
let recipeId = "";
const orders: string[] = [];

beforeAll(async () => {
  [G, L, T7, M] = [await makeCompany("g"), await makeCompany("l"), await makeCompany("t"), await makeCompany("m")];

  // G: sales. In range 1 Apr to 31 May 2026: S1, S2, S3 issued and S4 cancelled; S5 is the day before.
  const x = await prisma.contact.create({ data: { companyId: G.company.id, type: "CUSTOMER", name: `QA x ${tag}` } });
  const y = await prisma.contact.create({ data: { companyId: G.company.id, type: "CUSTOMER", name: `QA y ${tag}` } });
  gx = x;
  g.s1 = await sale(G, { contactId: x.id, date: "2026-04-10", sub: "1000", cgst: "90", sgst: "90", total: "1180" });
  g.s2 = await sale(G, { contactId: y.id, date: "2026-04-20", supply: "INTER", sub: "2000", igst: "360", total: "2360" });
  g.s3 = await sale(G, { contactId: x.id, date: "2026-05-05", supply: "NONE", sub: "500", total: "500", name: "=1+1" });
  g.s4 = await sale(G, { contactId: x.id, date: "2026-05-06", status: "CANCELLED", sub: "300", cgst: "27", sgst: "27", total: "354" });
  g.s5 = await sale(G, { contactId: x.id, date: "2026-03-31", sub: "100", cgst: "9", sgst: "9", total: "118" });

  // G: purchases. P1 and P2 received, P3 cancelled. P2 has one claimable and one not-claimable line.
  const z = await prisma.contact.create({ data: { companyId: G.company.id, type: "SUPPLIER", name: `QA z ${tag}` } });
  const gi = await G.item("bought");
  gp.p1 = await purchase(G, { supplierId: z.id, date: "2026-04-15", sub: "800", cgst: "72", sgst: "72", total: "944", itemId: gi.id, lines: [{ taxable: "800", cgst: "72", sgst: "72" }] });
  gp.p2 = await purchase(G, {
    supplierId: z.id, date: "2026-05-10", supply: "INTER", sub: "1000", igst: "180", roundOff: "0.30", total: "1180.30", itemId: gi.id,
    lines: [{ taxable: "600", igst: "108" }, { taxable: "400", igst: "72", noClaim: true }],
  });
  gp.p3 = await purchase(G, { supplierId: z.id, date: "2026-05-11", status: "CANCELLED", sub: "500", cgst: "45", sgst: "45", total: "590", itemId: gi.id, lines: [{ taxable: "500", cgst: "45", sgst: "45" }] });

  // L: Cx has four open invoices (relative to today), Cy two, Cs three old ones, Sz two bills.
  const today = todayIst();
  const ago = (n: number) => addDays(today, -n);
  const cx = await L.contact("CUSTOMER", "cx");
  const cy = await L.contact("CUSTOMER", "cy");
  const cs = await L.contact("CUSTOMER", "cs");
  const sz = await L.contact("SUPPLIER", "sz");
  l.cx = cx; l.cy = cy; l.cs = cs; l.sz = sz;
  const x10 = await sale(L, { contactId: cx.id, date: ago(10), sub: "1000", total: "1000" });
  const x45 = await sale(L, { contactId: cx.id, date: ago(45), sub: "500", total: "500" });
  await sale(L, { contactId: cx.id, date: ago(100), sub: "250", total: "250" });
  await sale(L, { contactId: cx.id, date: addDays(today, 5), sub: "100", total: "100" });
  await sale(L, { contactId: cx.id, date: ago(5), status: "CANCELLED", sub: "999", total: "999" });
  await payment(L, { dir: "RECEIVED", contactId: cx.id, amount: "300", on: ago(40), allocs: [{ saleId: x45.id, amount: "300" }] });
  await payment(L, { dir: "RECEIVED", contactId: cx.id, amount: "150", on: ago(3) });
  const y91 = await sale(L, { contactId: cy.id, date: ago(91), sub: "400", total: "400" });
  await sale(L, { contactId: cy.id, date: ago(61), sub: "80", total: "80" });
  await payment(L, { dir: "RECEIVED", contactId: cy.id, amount: "400", on: ago(80), allocs: [{ saleId: y91.id, amount: "400" }] });
  void x10;
  // Ce: the bucket edges, one invoice at each age (30 and 31, 60 and 61, 90 and 91 days) for 1, 2, 4, 8, 16 and 32.
  const ce = await L.contact("CUSTOMER", "ce");
  l.ce = ce;
  for (const [days, amount] of [[30, "1"], [31, "2"], [60, "4"], [61, "8"], [90, "16"], [91, "32"]] as const) await sale(L, { contactId: ce.id, date: ago(days), sub: amount, total: amount });
  // Cs: statement fixture in April 2026 (same date: the invoice came before the receipt).
  l.s5 = await sale(L, { contactId: cs.id, date: "2026-03-31", sub: "100", cgst: "9", sgst: "9", total: "118", at: "2026-03-31T05:00:00Z" });
  l.s6 = await sale(L, { contactId: cs.id, date: "2026-04-02", sub: "1000", total: "1000", at: "2026-04-02T05:00:00Z" });
  l.s7 = await sale(L, { contactId: cs.id, date: "2026-04-10", sub: "300", total: "300", at: "2026-04-10T05:00:00Z" });
  l.r1 = await payment(L, { dir: "RECEIVED", contactId: cs.id, amount: "400", on: "2026-04-05", at: "2026-04-05T05:00:00Z" });
  l.r2 = await payment(L, { dir: "RECEIVED", contactId: cs.id, amount: "200", on: "2026-04-10", at: "2026-04-10T06:00:00Z" });
  // Sz: bills 944 and 1,180.30, paid 500 against the first, 100 on account.
  const li = await L.item("bought");
  const b1 = await purchase(L, { supplierId: sz.id, date: "2026-04-15", sub: "944", total: "944", itemId: li.id });
  await purchase(L, { supplierId: sz.id, date: "2026-05-10", sub: "1180.30", total: "1180.30", itemId: li.id });
  await purchase(L, { supplierId: sz.id, date: "2026-05-11", status: "CANCELLED", sub: "50", total: "50", itemId: li.id });
  await payment(L, { dir: "PAID", contactId: sz.id, amount: "500", on: "2026-04-20", allocs: [{ purchaseId: b1.id, amount: "500" }] });
  await payment(L, { dir: "PAID", contactId: sz.id, amount: "100", on: "2026-05-20" });

  // T: stock lines (times in UTC; the IST day starts at 18:30 UTC the day before).
  const i1 = await T7.item("widget", { cost: "10", reorder: "20" });
  const i2 = await T7.item("gadget", { cost: "2.5", reorder: "5" });
  const i3 = await T7.item("nocost", { cost: "0", reorder: "0" });
  const i6 = await T7.item("sold out", { cost: "4", reorder: "3" });
  const i7 = await T7.item("bundle", { cost: "0", reorder: "0" });
  await T7.item("consulting", { kindId: T7.service.id });
  Object.assign(t, { i1, i2, i3, i6, i7 });
  await move(T7, i1.id, "PURCHASE_IN", "100", "2026-04-05T10:00:00Z");
  await move(T7, i1.id, "ADJUSTMENT", "5", "2026-04-09T18:15:00Z"); // 23:45 IST on 9 Apr: before the range
  await move(T7, i1.id, "ADJUSTMENT", "7", "2026-04-09T18:45:00Z"); // 00:15 IST on 10 Apr: inside
  await move(T7, i1.id, "SALE_OUT", "-30", "2026-04-20T10:00:00Z");
  await move(T7, i1.id, "SALE_OUT", "-62", "2026-05-10T10:00:00Z");
  await move(T7, i2.id, "PURCHASE_IN", "10", "2026-04-06T10:00:00Z");
  await move(T7, i2.id, "SALE_OUT", "-8", "2026-04-25T10:00:00Z");
  await move(T7, i3.id, "PURCHASE_IN", "4", "2026-04-06T10:00:00Z");
  await move(T7, i6.id, "PURCHASE_IN", "5", "2026-04-06T10:00:00Z");
  await move(T7, i6.id, "SALE_OUT", "-5", "2026-04-07T10:00:00Z");

  // T: production. Output item i7; two completed orders, one cancelled (made and taken back), one finished 23:30 IST on 31 Mar.
  const recipe = await prisma.recipe.create({ data: { companyId: T7.company.id, outputItemId: i7.id, requestKey: "rk", outputQuantity: "1", createdById: T7.owner.userId } });
  recipeId = recipe.id;
  const order = async (status: "COMPLETED" | "CANCELLED", quantity: string, cost: string | null, at: string | null) => {
    const o = await prisma.productionOrder.create({
      data: {
        companyId: T7.company.id, status, number: status === "COMPLETED" ? `PRD/${++seq}` : null, recipeId, recipeVersion: 1, recipeOutputQuantity: "1", outputItemId: i7.id, outputItemName: "QA bundle", outputUnitName: "Piece",
        quantity, componentCost: cost, requestKey: `k${++seq}`, completedAt: at ? T(at) : null, createdById: T7.owner.userId,
      },
    });
    orders.push(o.id);
    // A completed order has one run, dated by its India day; a cancelled one's run doesn't count.
    await prisma.productionRun.create({
      data: {
        companyId: T7.company.id, orderId: o.id, runNo: 1, status: status === "COMPLETED" ? "ACTIVE" : "CANCELLED", goodQuantity: quantity, rejectedQuantity: "0", materialCost: cost ?? "0",
        date: new Date(T(at ?? "2026-05-02T10:00:00Z").getTime() + 330 * 60_000), requestKey: `r${++seq}`, createdById: T7.owner.userId,
      },
    });
    return o;
  };
  const o1 = await order("COMPLETED", "10", "50", "2026-04-12T10:00:00Z");
  const o2 = await order("COMPLETED", "5", "30", "2026-04-30T19:00:00Z"); // 00:30 IST on 1 May
  const o3 = await order("CANCELLED", "3", null, null);
  await order("COMPLETED", "2", "9", "2026-03-31T18:00:00Z"); // 23:30 IST on 31 Mar: before April (no stock line, left out of the tie)
  await move(T7, i7.id, "PRODUCTION_IN", "10", "2026-04-12T10:00:00Z", o1.id);
  await move(T7, i7.id, "PRODUCTION_IN", "5", "2026-04-30T19:00:00Z", o2.id);
  await move(T7, i7.id, "PRODUCTION_IN", "3", "2026-05-02T10:00:00Z", o3.id);
  await move(T7, i7.id, "PRODUCTION_IN", "-3", "2026-05-02T11:00:00Z", o3.id);
  // Balances = the sum of the lines (checked by stock:check below).
  for (const [item, q] of [[i1, "20"], [i2, "2"], [i3, "4"], [i6, "0"], [i7, "15"]] as const) await balance(T7, item.id, q);

  // M: one sale of its own.
  const mc = await M.contact("CUSTOMER", "mc");
  await sale(M, { contactId: mc.id, date: "2026-04-11", sub: "777", total: "777" });
});

// ---------- R1 to R3 ----------

describe("registers and GST", () => {
  it("R1 lists the range newest first, with cancelled at 0 and totals of issued only", async () => {
    const r = ok(await salesRegister(G.owner, MAY));
    expect(r.rows.map((x) => x.number)).toEqual([g.s4, g.s3, g.s2, g.s1].map((s) => s.number));
    expect(r.rows[0]).toMatchObject({ status: "CANCELLED", taxable: "0.00", cgst: "0.00", total: "0.00", href: `/sales/${g.s4.id}` });
    expect(r.rows[2]).toMatchObject({ supplyType: "INTER", taxable: "2000.00", igst: "360.00", total: "2360.00" });
    // taxable 1000 + 2000 + 500; cgst 90; sgst 90; igst 360; total 1180 + 2360 + 500
    expect(r.totals).toEqual({ count: 3, taxable: "3500.00", cgst: "90.00", sgst: "90.00", igst: "360.00", total: "4040.00" });
    expect(r).toMatchObject({ total: 4, page: 1, pageCount: 1 });
    expect(r.basis).toContain("1 Apr 2026 to 31 May 2026");
  });
  it("R1 filters by contact and can leave cancelled ones out", async () => {
    const r = ok(await salesRegister(G.owner, { ...MAY, contactId: gx.id, includeCancelled: false }));
    expect(r.rows.map((x) => x.number)).toEqual([g.s3.number, g.s1.number]);
    expect(r.totals).toMatchObject({ count: 2, taxable: "1500.00", total: "1680.00" });
  });
  it("R2 lists bills with round off; totals skip the cancelled one", async () => {
    const r = ok(await purchaseRegister(G.owner, MAY));
    expect(r.rows.map((x) => x.status)).toEqual(["CANCELLED", "RECEIVED", "RECEIVED"]);
    expect(r.rows[0]).toMatchObject({ total: "0.00", roundOff: "0.00" });
    expect(r.totals).toEqual({ count: 2, taxable: "1800.00", cgst: "72.00", sgst: "72.00", igst: "180.00", roundOff: "0.30", total: "2124.30" });
  });
  it("R3 works out each month; claimable input is only the claimable lines", async () => {
    const r = ok(await gstSummary(G.owner, MAY));
    expect(r.rows.map((x) => x.month)).toEqual(["2026-04", "2026-05"]);
    // April: out 3000 taxable, 90 + 90 + 360 tax; in 800 with 72 + 72. Net 540 - 144 = 396.
    expect(r.rows[0]).toMatchObject({
      outTaxable: "3000.00", billOfSupplyValue: "0.00", outCgst: "90.00", outSgst: "90.00", outIgst: "360.00",
      inTaxable: "800.00", inCgst: "72.00", inSgst: "72.00", inIgst: "0.00", ncCgst: "0.00", ncSgst: "0.00", ncIgst: "0.00", inRoundOff: "0.00", netPayable: "396.00",
    });
    // May: only the bill of supply (500) out; in 1000 with 108 claimable and 72 not, round off 0.30. Net 0 - 108.
    expect(r.rows[1]).toMatchObject({
      outTaxable: "0.00", billOfSupplyValue: "500.00", inTaxable: "1000.00", inIgst: "108.00", ncIgst: "72.00", inRoundOff: "0.30", netPayable: "-108.00",
    });
    expect(r.totals).toMatchObject({ outTaxable: "3000.00", billOfSupplyValue: "500.00", inTaxable: "1800.00", inIgst: "108.00", ncIgst: "72.00", netPayable: "288.00" });
    expect(r.note).toBe("For your accountant to file. Moppo ERP does not file GST.");
  });
  it("tie 1: R1 totals equal the R3 outputs for the same month", async () => {
    for (const range of [{ from: "2026-04-01", to: "2026-04-30" }, MAY]) {
      const s = ok(await salesRegister(G.owner, range)).totals;
      const v = ok(await gstSummary(G.owner, range)).totals;
      const sum = [v.outTaxable, v.billOfSupplyValue, v.outCgst, v.outSgst, v.outIgst].reduce((a, b) => a.plus(b), new Prisma.Decimal(0));
      expect(sum.toFixed(2)).toBe(s.total);
    }
  });
  it("tie 2: R2 totals equal the R3 inputs, not-claimable tax and round off", async () => {
    const p = ok(await purchaseRegister(G.owner, MAY)).totals;
    const v = ok(await gstSummary(G.owner, MAY)).totals;
    const sum = [v.inTaxable, v.inCgst, v.inSgst, v.inIgst, v.ncCgst, v.ncSgst, v.ncIgst, v.inRoundOff].reduce((a, b) => a.plus(b), new Prisma.Decimal(0));
    expect(sum.toFixed(2)).toBe(p.total); // 1800 + 252 + 72 + 0.30 = 2124.30
  });
  it("tie 8 (registers): each href opens a document with the row's total", async () => {
    for (const r of ok(await salesRegister(G.owner, MAY)).rows.filter((x) => x.status === "ISSUED")) {
      const s = await prisma.sale.findUniqueOrThrow({ where: { id: r.href.split("/")[2] } });
      expect(s.total.toFixed(2)).toBe(r.total);
      expect(r.contactId).toBe(s.contactId);
    }
    for (const r of ok(await purchaseRegister(G.owner, MAY)).rows.filter((x) => x.status === "RECEIVED")) {
      const p = await prisma.purchase.findUniqueOrThrow({ where: { id: r.href.split("/")[2] } });
      expect(p.total.toFixed(2)).toBe(r.total);
      expect(r.supplierId).toBe(p.supplierId);
    }
  });
  it("tie 9: cancelling a document removes it from every total and keeps it listed at 0", async () => {
    const june = { from: "2026-06-01", to: "2026-06-30" };
    const zero = ok(await salesRegister(G.owner, june)).totals;
    expect(zero).toMatchObject({ count: 0, total: "0.00" });
    const z = await prisma.contact.findFirstOrThrow({ where: { companyId: G.company.id, type: "SUPPLIER" } });
    const it = await prisma.item.findFirstOrThrow({ where: { companyId: G.company.id } });
    const s = await sale(G, { contactId: gx.id, date: "2026-06-15", sub: "200", cgst: "18", sgst: "18", total: "236" });
    const p = await purchase(G, { supplierId: z.id, date: "2026-06-16", sub: "100", cgst: "9", sgst: "9", total: "118", itemId: it.id, lines: [{ taxable: "100", cgst: "9", sgst: "9" }] });
    expect(ok(await salesRegister(G.owner, june)).totals).toMatchObject({ count: 1, total: "236.00" });
    expect(ok(await gstSummary(G.owner, june)).totals).toMatchObject({ outTaxable: "200.00", inTaxable: "100.00", netPayable: "18.00" }); // 36 - 18
    await prisma.sale.update({ where: { id: s.id }, data: { status: "CANCELLED" } });
    await prisma.purchase.update({ where: { id: p.id }, data: { status: "CANCELLED" } });
    const r1 = ok(await salesRegister(G.owner, june));
    expect(r1.totals).toMatchObject({ count: 0, taxable: "0.00", total: "0.00" });
    expect(r1.rows).toHaveLength(1);
    expect(r1.rows[0]).toMatchObject({ status: "CANCELLED", total: "0.00", taxable: "0.00" });
    expect(ok(await purchaseRegister(G.owner, june))).toMatchObject({ totals: { count: 0, total: "0.00" }, total: 1 });
    expect(ok(await salesRegister(G.owner, { ...june, includeCancelled: false })).rows).toHaveLength(0);
    expect(ok(await gstSummary(G.owner, june)).totals).toMatchObject({ outTaxable: "0.00", inTaxable: "0.00", netPayable: "0.00" });
  });
});

// ---------- R4 to R6 ----------

describe("ageing and statements", () => {
  it("R4 buckets open invoices by age and keeps money on account apart", async () => {
    const r = ok(await receivablesAgeing(L.owner, {}));
    const byName = (n: string) => r.rows.find((x) => x.contactId === l[n].id)!;
    // Cx: 1000 (10 days) + 100 (future) = 1100; 500 - 300 paid = 200 (45 days); 250 (100 days); cancelled 999 ignored. 150 on account.
    expect(byName("cx")).toMatchObject({ b0_30: "1100.00", b31_60: "200.00", b61_90: "0.00", b90plus: "250.00", open: "1550.00", onAccount: "150.00", net: "1400.00" });
    expect(byName("cy")).toMatchObject({ b61_90: "80.00", open: "80.00", onAccount: "0.00" }); // the 400 invoice is paid in full
    // Cs: 118 + 1000 + 300 are all over 90 days old; 600 received and not allocated.
    expect(byName("cs")).toMatchObject({ b90plus: "1418.00", open: "1418.00", onAccount: "600.00", net: "818.00" });
    expect(byName("ce")).toMatchObject({ b0_30: "1.00", b31_60: "6.00", b61_90: "24.00", b90plus: "32.00", open: "63.00" }); // 30 | 31 and 60 | 61 and 90 | 91 days
    expect(r.rows.map((x) => x.contactId)).toEqual([l.cx.id, l.cs.id, l.cy.id, l.ce.id]); // largest open first
    expect(r.totals).toEqual({ b0_30: "1101.00", b31_60: "206.00", b61_90: "104.00", b90plus: "1700.00", open: "3111.00", onAccount: "750.00", net: "2361.00" });
    expect(byName("cx").statementHref).toBe(`/reports/statement/${l.cx.id}?side=RECEIVABLE`);
  });
  it("R5 does the same for bills we owe", async () => {
    const r = ok(await payablesAgeing(L.owner, {}));
    // 944 - 500 = 444 and 1180.30, both over 90 days; 100 paid on account.
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ contactId: l.sz.id, b90plus: "1624.30", open: "1624.30", onAccount: "100.00", net: "1524.30" });
  });
  it("tie 3: ageing totals equal the sum of every contact's balance", async () => {
    const contacts = await prisma.contact.findMany({ where: { companyId: L.company.id } });
    const sum = { recDue: new Prisma.Decimal(0), recOn: new Prisma.Decimal(0), payDue: new Prisma.Decimal(0), payOn: new Prisma.Decimal(0) };
    for (const c of contacts) {
      const b = ok(await contactBalance(L.owner, { contactId: c.id }));
      sum.recDue = sum.recDue.plus(b.receivable.due); sum.recOn = sum.recOn.plus(b.receivable.onAccount);
      sum.payDue = sum.payDue.plus(b.payable!.due); sum.payOn = sum.payOn.plus(b.payable!.onAccount);
    }
    const [r4, r5] = [ok(await receivablesAgeing(L.owner, {})).totals, ok(await payablesAgeing(L.owner, {})).totals];
    expect([r4.open, r4.onAccount, r5.open, r5.onAccount]).toEqual([sum.recDue, sum.recOn, sum.payDue, sum.payOn].map((v) => v.toFixed(2)));
  });
  it("R6 gives a customer statement with a running balance and the opening row", async () => {
    const r = ok(await statement(L.owner, { contactId: l.cs.id, from: "2026-04-01", to: "2026-04-30" }));
    expect(r.side).toBe("RECEIVABLE");
    expect(r.rows.map((x) => [x.type, x.debit, x.credit, x.balance])).toEqual([
      ["OPENING", "0.00", "0.00", "118.00"],
      ["INVOICE", "1000.00", "0.00", "1118.00"],
      ["RECEIPT", "0.00", "400.00", "718.00"],
      ["INVOICE", "300.00", "0.00", "1018.00"],
      ["RECEIPT", "0.00", "200.00", "818.00"],
    ]);
    expect(r.totals).toEqual({ opening: "118.00", debit: "1300.00", credit: "600.00", closing: "818.00" });
    expect(r.rows[1].href).toBe(`/sales/${l.s6.id}`);
    expect(r.rows[2].href).toBe(`/payments/${l.r1.id}`);
  });
  it("R6 gives a supplier statement, and tie 4: closing equals the contact's net balance", async () => {
    const r = ok(await statement(L.owner, { contactId: l.sz.id, from: "2026-04-01", to: "2026-05-31" }));
    expect(r.side).toBe("PAYABLE");
    expect(r.rows.map((x) => x.balance)).toEqual(["0.00", "944.00", "444.00", "1624.30", "1524.30"]);
    expect(r.totals).toEqual({ opening: "0.00", debit: "600.00", credit: "2124.30", closing: "1524.30" });
    expect(r.rows[1].href).toMatch(/^\/purchases\//);
    const b = ok(await contactBalance(L.owner, { contactId: l.sz.id }));
    expect(new Prisma.Decimal(r.totals.closing).equals(b.payable!.net)).toBe(true); // the balance text drops trailing zeros
    const cs = ok(await statement(L.owner, { contactId: l.cs.id, from: "2026-04-01", to: "2026-12-31" }));
    expect(new Prisma.Decimal(cs.totals.closing).equals(ok(await contactBalance(L.owner, { contactId: l.cs.id })).receivable.net)).toBe(true);
  });
  it("R6 pages a long statement without losing the opening row", async () => {
    const r = ok(await statement(L.owner, { contactId: l.cs.id, from: "2026-04-01", to: "2026-04-30", page: 2 }));
    expect(r).toMatchObject({ page: 2, total: 5, pageCount: 1, rows: [] });
  });
  it("R6 refuses a missing contact, a mismatched side, and a BOTH contact without a side", async () => {
    expect(code(await statement(L.owner, { contactId: "nope" }))).toBe("NOT_FOUND");
    expect(code(await statement(L.owner, { contactId: l.cs.id, side: "PAYABLE" }))).toBe("INVALID");
    const both = await L.contact("BOTH", "both");
    const r = await statement(L.owner, { contactId: both.id });
    expect(r).toMatchObject({ ok: false, error: { code: "INVALID", field: "side" } });
    expect(code(await statement(L.owner, { contactId: both.id, side: "RECEIVABLE" }))).toBe("OK");
  });
});

// ---------- R7 to R10 ----------

describe("stock and production", () => {
  it("the fixture's balances match its lines (stock:check)", async () => {
    expect(await checkBalances(T7.company.id)).toEqual([]);
  });
  it("R7 values on hand at cost, skipping zero stock and services", async () => {
    const r = ok(await stockValuation(T7.owner, {}));
    expect(r.rows.map((x) => [x.name, x.onHand, x.costPrice, x.value, x.noCost])).toEqual([
      ["QA bundle", "15.000", "0.00", "0.00", true],
      ["QA gadget", "2.000", "2.50", "5.00", false],
      ["QA nocost", "4.000", "0.00", "0.00", true],
      ["QA widget", "20.000", "10.00", "200.00", false],
    ]);
    expect(r.totals).toEqual({ count: 4, value: "205.00" }); // 20 x 10 + 2 x 2.50
    expect(ok(await stockValuation(T7.owner, { includeZero: true })).totals.count).toBe(5);
    expect(ok(await stockValuation(T7.owner, { q: "gadg" })).rows).toHaveLength(1);
  });
  it("R8 shows opening, in, out and closing, with the IST day edge and no all-zero items", async () => {
    const r = ok(await stockMovement(T7.owner, { from: "2026-04-10", to: "2026-05-31" }));
    expect(r.rows.map((x) => [x.name, x.opening, x.in, x.out, x.closing])).toEqual([
      ["QA bundle", "0.000", "18.000", "3.000", "15.000"],
      ["QA gadget", "10.000", "0.000", "8.000", "2.000"],
      ["QA nocost", "4.000", "0.000", "0.000", "4.000"],
      ["QA widget", "105.000", "7.000", "92.000", "20.000"], // 100 + 5 before; +7 at 00:15 IST on the 10th
    ]);
    expect(r.rows[3].href).toBe(`/stock/${t.i1.id}`);
  });
  it("tie 5: R7 on hand matches R8 closing when the range runs to today", async () => {
    const m = ok(await stockMovement(T7.owner, { from: "2026-04-01", to: todayIst() }));
    const v = ok(await stockValuation(T7.owner, {}));
    for (const row of v.rows) expect(m.rows.find((x) => x.itemId === row.itemId)?.closing).toBe(row.onHand);
    expect(v.totals.value).toBe(v.rows.reduce((a, x) => a.plus(x.value), new Prisma.Decimal(0)).toFixed(2));
  });
  it("R9 lists items at or below their reorder level, most short first", async () => {
    const r = ok(await lowStock(T7.owner, {}));
    expect(r.rows.map((x) => [x.name, x.onHand, x.reorderLevel, x.shortBy])).toEqual([
      ["QA gadget", "2.000", "5.000", "3.000"],
      ["QA sold out", "0.000", "3.000", "3.000"],
      ["QA widget", "20.000", "20.000", "0.000"],
    ]);
    expect(r.totals.count).toBe(3);
  });
  it("tie 6: R9 rows all appear in the stock list's Low or Out filters", async () => {
    const [low, out] = [ok(await listStock(T7.owner, { stock: "low" })), ok(await listStock(T7.owner, { stock: "out" }))];
    const ids = new Set([...low.rows, ...out.rows].map((x) => x.id));
    for (const row of ok(await lowStock(T7.owner, {})).rows) expect(ids.has(row.itemId)).toBe(true);
  });
  it("R10 sums completed orders per recipe by IST completion day", async () => {
    const april = ok(await productionOutput(T7.owner, { from: "2026-04-01", to: "2026-04-30" }));
    expect(april.rows).toEqual([expect.objectContaining({ recipeId, outputItemName: "QA bundle", orders: 1, quantity: "10.000", componentCost: "50.00", href: `/production/recipes/${recipeId}/edit` })]);
    const into = ok(await productionOutput(T7.owner, { from: "2026-04-01", to: "2026-05-01" }));
    expect(into.rows).toHaveLength(1);
    expect(into.rows[0]).toMatchObject({ orders: 2, quantity: "15.000", componentCost: "80.00" }); // the order done at 00:30 IST on 1 May joins; the 23:30 IST 31 Mar one never does
    expect(into.totals).toEqual({ orders: 2, componentCost: "80.00" });
  });
  it("tie 7: R10 quantity equals the PRODUCTION_IN lines of those orders, net of the cancel", async () => {
    const r = ok(await productionOutput(T7.owner, { from: "2026-04-01", to: "2026-05-31" }));
    const lines = await prisma.stockMovement.aggregate({ _sum: { quantity: true }, where: { companyId: T7.company.id, type: "PRODUCTION_IN", refId: { in: orders } } });
    expect(r.rows[0].quantity).toBe(lines._sum.quantity!.toFixed(3));
  });
});

// ---------- Charts (contract section 12) ----------

describe("charts", () => {
  const dsum = (xs: string[]) => xs.reduce((a, b) => a.plus(b), new Prisma.Decimal(0)).toFixed(2);

  it("R1 and R2: months and top contact add up to the table; every month is there", async () => {
    const r = ok(await salesRegister(G.owner, MAY));
    // April: 1180 + 2360 in 2 invoices; May: 500 in 1 (the cancelled 354 is not counted).
    expect(r.chart.byMonth).toEqual([{ month: "2026-04", total: "3540.00", count: 2 }, { month: "2026-05", total: "500.00", count: 1 }]);
    expect(dsum(r.chart.byMonth.map((m) => m.total))).toBe(r.totals.total);
    expect(r.chart.byMonth.reduce((a, m) => a + m.count, 0)).toBe(r.totals.count);
    // y 2360; x 1180 + 500 = 1680.
    expect(r.chart.topCustomers.map((c) => [c.name, c.total])).toEqual([[`QA y ${tag}`, "2360.00"], [`QA x ${tag}`, "1680.00"]]);
    expect(r.chart.topCustomers[0].href).toBe(`/reports/sales-register?contactId=${r.chart.topCustomers[0].contactId}&from=2026-04-01&to=2026-05-31`);
    expect(r.chart.customerCount).toBe(2);
    const empty = ok(await salesRegister(G.owner, { from: "2026-01-01", to: "2026-02-28" }));
    expect(empty.chart).toEqual({ byMonth: [{ month: "2026-01", total: "0.00", count: 0 }, { month: "2026-02", total: "0.00", count: 0 }], topCustomers: [], customerCount: 0 });
    const p = ok(await purchaseRegister(G.owner, MAY));
    expect(p.chart.byMonth).toEqual([{ month: "2026-04", total: "944.00", count: 1 }, { month: "2026-05", total: "1180.30", count: 1 }]); // total includes round off
    expect(dsum(p.chart.byMonth.map((m) => m.total))).toBe(p.totals.total);
    expect(p.chart.topSuppliers).toHaveLength(1);
    expect(p.chart.topSuppliers[0]).toMatchObject({ total: "2124.30", href: expect.stringContaining("/reports/purchase-register?contactId=") });
    expect(p.chart.supplierCount).toBe(1);
  });
  it("R1 chart follows the contact filter", async () => {
    const r = ok(await salesRegister(G.owner, { ...MAY, contactId: gx.id }));
    expect(r.chart.byMonth.map((m) => m.total)).toEqual(["1180.00", "500.00"]);
    expect(r.chart.customerCount).toBe(1);
  });
  it("R3: output tax and claimable input tax per month add up to the totals", async () => {
    const r = ok(await gstSummary(G.owner, MAY));
    // April out 90 + 90 + 360 = 540, in 72 + 72 = 144; May out 0, in 108 (the 72 is not claimable).
    expect(r.rows.map((x) => [x.outTax, x.inTaxClaimable])).toEqual([["540.00", "144.00"], ["0.00", "108.00"]]);
    expect(r.totals).toMatchObject({ outTax: "540.00", inTaxClaimable: "252.00" });
    expect(r.totals.outTax).toBe(dsum([r.totals.outCgst, r.totals.outSgst, r.totals.outIgst]));
    expect(r.totals.inTaxClaimable).toBe(dsum([r.totals.inCgst, r.totals.inSgst, r.totals.inIgst]));
  });
  it("R4 and R5: buckets equal the totals row; the top contacts equal their own rows", async () => {
    for (const [run, ctx] of [[receivablesAgeing, L.owner], [payablesAgeing, L.owner]] as const) {
      const r = ok(await run(ctx, {}));
      const { b0_30, b31_60, b61_90, b90plus } = r.totals;
      expect(r.chart.buckets).toEqual({ b0_30, b31_60, b61_90, b90plus });
      for (const c of r.chart.topContacts) {
        const own = ok(await run(ctx, { contactId: c.contactId }));
        expect(own.rows).toHaveLength(1);
        expect(c.open).toBe(own.rows[0].open);
        expect(c.statementHref).toBe(own.rows[0].statementHref);
      }
    }
    expect(ok(await receivablesAgeing(L.owner, {})).chart.topContacts.map((c) => c.contactId)).toEqual([l.cx.id, l.cs.id, l.cy.id, l.ce.id]);
  });
  it("tie 11: with more than 5 contacts only the top 5 are returned, ties by name, cancelled never counted", async () => {
    const C = await makeCompany("c");
    const amounts: [string, string][] = [["c1", "700"], ["c2", "600"], ["c3", "500"], ["c4", "400"], ["c5", "300"], ["c6", "300"], ["c7", "200"], ["c8", "100"]];
    for (const [name, a] of amounts) {
      const c = await C.contact("CUSTOMER", name);
      await sale(C, { contactId: c.id, date: "2026-04-10", sub: a, total: a });
      if (name === "c8") await sale(C, { contactId: c.id, date: "2026-04-11", status: "CANCELLED", sub: "9999", total: "9999" });
    }
    const range = { from: "2026-04-01", to: "2026-04-30" };
    const r = ok(await salesRegister(C.owner, range));
    expect(r.chart.topCustomers.map((c) => [c.name, c.total])).toEqual(["c1:700", "c2:600", "c3:500", "c4:400", "c5:300"].map((s) => [`QA ${s.split(":")[0]} ${tag}`, `${s.split(":")[1]}.00`]));
    expect(r.chart.customerCount).toBe(8);
    for (const c of r.chart.topCustomers) expect(ok(await salesRegister(C.owner, { ...range, contactId: c.contactId })).totals.total).toBe(c.total);
    const a = ok(await receivablesAgeing(C.owner, {}));
    expect(a.chart.topContacts.map((c) => c.open)).toEqual(["700.00", "600.00", "500.00", "400.00", "300.00"]);
    expect(a.chart.topContacts[4].contactName).toBe(`QA c5 ${tag}`);
  });
  it("R7: value and count by type equal the table; types past 8 become one Other row; no-cost items are counted", async () => {
    const r = ok(await stockValuation(T7.owner, {}));
    expect(r.chart).toEqual({ byKind: [{ kindId: T7.product.id, kindName: "Product", count: 4, value: "205.00" }], noCostCount: 2 }); // nocost and bundle
    const K = await makeCompany("k");
    for (let i = 1; i <= 10; i++) {
      const kind = await prisma.itemKind.create({ data: { companyId: K.company.id, name: `K${String(i).padStart(2, "0")}`, tracksStock: true, canSell: true } });
      const it = await K.item(`k${i}`, { cost: String(i * 10), kindId: kind.id });
      await balance(K, it.id, "1");
    }
    const k = ok(await stockValuation(K.owner, {}));
    expect(k.chart.byKind.map((x) => [x.kindName, x.value])).toEqual([...[10, 9, 8, 7, 6, 5, 4, 3].map((i) => [`K${String(i).padStart(2, "0")}`, `${i * 10}.00`]), ["Other types", "30.00"]]);
    expect(k.chart.byKind[8]).toMatchObject({ kindId: null, count: 2 });
    expect(dsum(k.chart.byKind.map((x) => x.value))).toBe(k.totals.value); // 550
    expect(k.chart.byKind.reduce((a, x) => a + x.count, 0)).toBe(k.totals.count);
    await prisma.stockBalance.deleteMany({ where: { companyId: K.company.id } }); // balances with no lines would fail `stock:check`
  });
  it("R8: one item's monthly in and out tie to the row; no chart without an item; quantities only", async () => {
    const range = { from: "2026-04-10", to: "2026-05-31" };
    const none = ok(await stockMovement(T7.owner, range));
    expect(none.chart).toEqual({ series: null });
    const r = ok(await stockMovement(T7.owner, { ...range, itemId: t.i1.id }));
    // April: +7 in, 30 out; May: 62 out. 105 + 7 - 92 = 20.
    expect(r.chart.series).toEqual({ unit: "Piece", points: [{ month: "2026-04", in: "7.000", out: "30.000", closing: expect.any(String) }, { month: "2026-05", in: "0.000", out: "62.000", closing: expect.any(String) }] });
    // In hand at each month end: April is the opening plus April's movement, May is the row's closing.
    const [april, may] = r.chart.series!.points;
    expect(april.closing).toBe(new Prisma.Decimal(r.rows[0].opening).plus("7").minus("30").toFixed(3));
    expect(may.closing).toBe(r.rows[0].closing);
    const row = r.rows[0];
    const net = new Prisma.Decimal(row.opening).plus(dsum(r.chart.series!.points.map((p) => p.in))).minus(dsum(r.chart.series!.points.map((p) => p.out)));
    expect(net.toFixed(3)).toBe(row.closing);
    const staff = ok(await stockMovement(T7.staff, { ...range, itemId: t.i1.id }));
    expect(Object.keys(staff.chart.series!.points[0])).toEqual(["month", "in", "out", "closing"]);
    expect(ok(await stockMovement(G.owner, { ...range, itemId: t.i1.id })).chart).toEqual({ series: null }); // another company's item
  });
  it("R10: orders per month add up to the total; quantity only for one item", async () => {
    const r = ok(await productionOutput(T7.owner, MAY));
    expect(r.chart.byMonth).toEqual([{ month: "2026-04", orders: 1, quantity: null }, { month: "2026-05", orders: 1, quantity: null }]); // the 5 finished 00:30 IST on 1 May
    expect(r.chart.byMonth.reduce((a, m) => a + m.orders, 0)).toBe(r.totals.orders);
    const one_ = ok(await productionOutput(T7.owner, { ...MAY, outputItemId: t.i7.id }));
    expect(one_.chart.byMonth.map((m) => m.quantity)).toEqual(["10.000", "5.000"]);
    expect(dsum(one_.chart.byMonth.map((m) => m.quantity!))).toBe("15.00");
    expect(one_.rows[0].quantity).toBe("15.000");
  });
  it("tie 12: a chart goes only to roles that may see its report", async () => {
    const refused = [
      await purchaseRegister(G.staff, MAY), await gstSummary(G.staff, MAY), await receivablesAgeing(L.staff, {}), await payablesAgeing(L.staff, {}),
      await stockValuation(T7.staff, {}), await productionOutput(T7.staff, {}),
    ];
    for (const r of refused) expect(r).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(ok(await salesRegister(G.staff, MAY)).chart.byMonth).toHaveLength(2);
  });
  it("the export carries no chart and writes the same file", async () => {
    const f = await csvOf(await exportReport(G.owner, { report: "sales-register", ...MAY }));
    expect(f.text).not.toMatch(/byMonth|topCustomers/);
  });
});

// ---------- Roles, tenancy, errors, export ----------

describe("roles", () => {
  it("staff may open sales register, stock movement and low stock; nothing else", async () => {
    const s = G.staff;
    expect(code(await salesRegister(s, MAY))).toBe("OK");
    expect(code(await stockMovement({ ...T7.staff }, MAY))).toBe("OK");
    expect(code(await lowStock(T7.staff, {}))).toBe("OK");
    const refused = [
      await purchaseRegister(s, MAY), await gstSummary(s, MAY), await receivablesAgeing(L.staff, {}), await payablesAgeing(L.staff, {}),
      await statement(L.staff, { contactId: l.cs.id }), await stockValuation(T7.staff, {}), await productionOutput(T7.staff, {}),
    ];
    for (const r of refused) expect(r).toMatchObject({ ok: false, error: { code: "FORBIDDEN", message: "Not allowed for your role." } });
  });
  it("staff see quantities, never cost or value", async () => {
    const m = ok(await stockMovement(T7.staff, MAY));
    const low = ok(await lowStock(T7.staff, {}));
    for (const row of [...m.rows, ...low.rows]) expect(Object.keys(row).filter((k) => /cost|value|price/i.test(k))).toEqual([]);
  });
  it("the export obeys the same rules", async () => {
    expect(code(await exportReport(G.staff, { report: "sales-register", ...MAY }))).toBe("OK");
    expect(code(await exportReport(G.staff, { report: "purchase-register", ...MAY }))).toBe("FORBIDDEN");
    expect(code(await exportReport(G.staff, { report: "gst-summary", ...MAY }))).toBe("FORBIDDEN");
  });
  it("lists the reports each role may open", async () => {
    expect(ok(await listAvailableReports(G.staff))).toEqual(["sales-register", "stock-movement", "low-stock"]);
    expect(ok(await listAvailableReports(G.admin))).toHaveLength(10);
    expect(ok(await listAvailableReports(G.owner))).toHaveLength(10);
  });
});

describe("tenancy and input checks", () => {
  it("never shows another company's documents, contacts or items", async () => {
    expect(ok(await salesRegister(M.owner, MAY)).totals).toMatchObject({ count: 1, total: "777.00" });
    expect(ok(await salesRegister(G.owner, MAY)).rows.map((x) => x.number)).not.toContain("QA/777");
    expect(code(await statement(M.owner, { contactId: l.cs.id }))).toBe("NOT_FOUND");
    expect(ok(await stockValuation(M.owner, {})).rows).toEqual([]);
    expect(ok(await receivablesAgeing(M.owner, {})).rows.map((x) => x.open)).toEqual(["777.00"]); // only its own invoice
    expect(ok(await salesRegister(M.owner, { ...MAY, contactId: gx.id })).rows).toEqual([]);
  });
  it("the item picker lists every active item of this company, staff too", async () => {
    const plain = await G.item("pick-plain"); // no sale, purchase or recipe use needed
    const off = await G.item("pick-off");
    await prisma.item.update({ where: { id: off.id }, data: { isActive: false } });
    expect(ok(await searchReportItems(G.staff, { q: "pick-" })).map((i) => i.id)).toEqual([plain.id]);
    expect(ok(await searchReportItems(M.owner, { q: "pick-" }))).toEqual([]);
  });
  it("refuses a reversed range, a range over 731 days, and a bad page or date", async () => {
    expect(await salesRegister(G.owner, { from: "2026-05-02", to: "2026-05-01" })).toMatchObject({ ok: false, error: { code: "INVALID", field: "to" } });
    expect(code(await salesRegister(G.owner, { from: "2024-01-01", to: "2026-01-02" }))).toBe("RANGE_TOO_LONG");
    expect(code(await salesRegister(G.owner, { from: "2024-01-01", to: "2026-01-01" }))).toBe("OK");
    expect(await salesRegister(G.owner, { page: 0 })).toMatchObject({ ok: false, error: { code: "INVALID", field: "page" } });
    expect(await salesRegister(G.owner, { from: "2026-02-30" })).toMatchObject({ ok: false, error: { code: "INVALID", field: "from" } });
    expect(code(await exportReport(G.owner, { report: "nope" }))).toBe("INVALID");
  });
  it("writes nothing while reports run", async () => {
    const mine = { companyId: { in: [G, L, T7].map((c) => c.company.id) } }; // other test runs write to this database too
    const count = () =>
      Promise.all([prisma.sale.count({ where: mine }), prisma.purchase.count({ where: mine }), prisma.payment.count({ where: mine }), prisma.stockMovement.count({ where: mine }), prisma.stockBalance.count({ where: mine }), prisma.auditLog.count({ where: mine })]);
    const before = await count();
    await salesRegister(G.owner, MAY); await gstSummary(G.owner, MAY); await receivablesAgeing(L.owner, {}); await statement(L.owner, { contactId: l.cs.id });
    await stockValuation(T7.owner, {}); await productionOutput(T7.owner, {});
    expect(await count()).toEqual(before);
  });
});

describe("CSV export", () => {
  it("writes the sales register with the BOM, CRLF, a guarded name, the cancelled row at 0 and a totals row", async () => {
    const { filename, text } = await csvOf(await exportReport(G.owner, { report: "sales-register", ...MAY }));
    expect(filename).toBe("sales-register_2026-04-01_2026-05-31.csv");
    expect(text.startsWith("\uFEFFDate,Invoice,Buyer,")).toBe(true);
    expect(text.slice(1).split("\r\n")).toEqual([
      "Date,Invoice,Buyer,Buyer GSTIN,Supply,Taxable value,CGST,SGST,IGST,Total,Status",
      `2026-05-06,${g.s4.number},QA buyer,,Same state,0.00,0.00,0.00,0.00,0.00,Cancelled`,
      `2026-05-05,${g.s3.number},'=1+1,,Bill of supply,500.00,0.00,0.00,0.00,500.00,Issued`,
      `2026-04-20,${g.s2.number},QA buyer,,Other state,2000.00,0.00,0.00,360.00,2360.00,Issued`,
      `2026-04-10,${g.s1.number},QA buyer,,Same state,1000.00,90.00,90.00,0.00,1180.00,Issued`,
      "Total,3 invoices,,,,3500.00,90.00,90.00,360.00,4040.00,",
      "",
    ]);
  });
  it("ends the GST file with the accountant note", async () => {
    const { text } = await csvOf(await exportReport(G.owner, { report: "gst-summary", ...MAY }));
    expect(text.trimEnd().split("\r\n").at(-1)).toBe("For your accountant to file. Moppo ERP does not file GST.");
  });
  it("names ageing, stock valuation and low stock files by today's date", async () => {
    const today = todayIst();
    expect(ok(await exportReport(L.owner, { report: "receivables" })).filename).toBe(`receivables_${today}.csv`);
    expect(ok(await exportReport(T7.owner, { report: "stock-valuation" })).filename).toBe(`stock-valuation_${today}.csv`);
    expect(ok(await exportReport(T7.owner, { report: "low-stock" })).filename).toBe(`low-stock_${today}.csv`);
  });
  it("allows 10 exports a minute per person, then says RATE_LIMITED", async () => {
    const user = (await makeCompany("rate")).owner;
    for (let i = 0; i < 10; i++) expect(code(await exportReport(user, { report: "low-stock" }))).toBe("OK");
    expect(await exportReport(user, { report: "low-stock" })).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
  });
});

// ---------- Speed: a company with 50,000 invoice lines ----------

describe("speed at 50,000 invoice lines", () => {
  let P: Co;
  const co = () => P.company.id;
  const LINES = 50_000;
  const times: Record<string, number> = {};

  // Erased with the app's own 30-day wipe, the only way past the lock on stock lines.
  const erase = async (id: string) => {
    await prisma.company.update({ where: { id }, data: { deletedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000) } });
    await wipeCompany(id);
    await prisma.companyWipe.delete({ where: { companyId: id } });
  };

  beforeAll(async () => {
    // Leftovers of killed runs. A day old, so a run going on right now keeps its own.
    const stale = await prisma.company.findMany({
      where: { name: { startsWith: "QA perf qa" }, createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      select: { id: true },
    });
    for (const c of stale) await erase(c.id);
    P = await makeCompany("perf");
    const item = await P.item("perf item");
    const fill = (n: number, kind: "CUSTOMER" | "SUPPLIER") =>
      prisma.contact.createMany({ data: Array.from({ length: n }, (_, i) => ({ companyId: co(), type: kind, name: `QA ${kind} ${i} ${tag}` })) });
    await fill(50, "CUSTOMER");
    await fill(50, "SUPPLIER");
    await prisma.item.createMany({
      data: Array.from({ length: 200 }, (_, i) => ({
        companyId: co(), kindId: P.product.id, unitId: P.unit.id, unit: "Piece", sku: `QA-P-${tag}-${i}`, name: `QA perf ${i}`, hsn: "9405", taxRate: "18", salePrice: "100", costPrice: "3", reorderLevel: "5",
      })),
    });
    // One sale per line: LINES sales over 180 days from 1 Apr 2026, 118 each; a last one in 2025 for the export cap.
    await prisma.$executeRaw`
      WITH c AS (SELECT array_agg(id ORDER BY id) AS a FROM "Contact" WHERE "companyId" = ${co()} AND type = 'CUSTOMER'::"ContactType")
      INSERT INTO "Sale" (id, "companyId", status, number, "contactId", "buyerName", "invoiceDate", "supplyType", subtotal, cgst, sgst, igst, total, "requestKey", "createdById", "issuedAt", "createdAt", "updatedAt")
      SELECT gen_random_uuid()::text, ${co()}::text, 'ISSUED'::"SaleStatus", 'QA/P/' || g, c.a[1 + g % 50], 'QA buyer', '2026-04-01'::date + (g % 180)::int, 'INTRA'::"SaleSupplyType",
        100, 9, 9, 0, 118, 'p' || g, ${P.owner.userId}::text, now(), now(), now()
      FROM c, generate_series(1, ${LINES}) g`;
    await prisma.$executeRaw`
      INSERT INTO "SaleLine" (id, "companyId", "saleId", "lineNo", "itemId", "itemName", "unitName", quantity, "unitPrice", "taxRate", "taxableAmount", cgst, sgst, igst, "lineTotal")
      SELECT gen_random_uuid()::text, ${co()}::text, s.id, 1, ${item.id}::text, 'QA perf', 'Piece', 1, 100, 18, 100, 9, 9, 0, 118 FROM "Sale" s WHERE s."companyId" = ${co()}`;
    const first = await prisma.contact.findFirstOrThrow({ where: { companyId: co(), type: "CUSTOMER" } });
    await sale(P, { contactId: first.id, date: "2025-01-01", sub: "100", cgst: "9", sgst: "9", total: "118" });
    // 10,000 bills of 2 lines each.
    await prisma.$executeRaw`
      WITH c AS (SELECT array_agg(id ORDER BY id) AS a FROM "Contact" WHERE "companyId" = ${co()} AND type = 'SUPPLIER'::"ContactType")
      INSERT INTO "Purchase" (id, "companyId", status, number, "supplierId", "supplierName", "billNo", "billDate", "supplyType", subtotal, cgst, sgst, igst, "roundOff", total,
        "companyGstRegistration", "requestKey", "createdById", "createdAt", "updatedAt")
      SELECT gen_random_uuid()::text, ${co()}::text, 'RECEIVED'::"PurchaseStatus", 'QA/B/' || g, c.a[1 + g % 50], 'QA supplier', 'B' || g, '2026-04-01'::date + (g % 180)::int, 'INTRA'::"SupplyType",
        200, 18, 18, 0, 0, 236, 'REGULAR'::"GstRegistration", 'b' || g, ${P.owner.userId}::text, now(), now()
      FROM c, generate_series(1, 10000) g`;
    await prisma.$executeRaw`
      INSERT INTO "PurchaseLine" (id, "companyId", "purchaseId", "lineNo", "itemId", "itemName", "unitName", quantity, rate, "taxableAmount", "taxRate", cgst, sgst, igst, "lineTotal", "gstNotClaimable")
      SELECT gen_random_uuid()::text, ${co()}::text, p.id, n, ${item.id}::text, 'QA perf', 'Piece', 1, 100, 100, 18, 9, 9, 0, 118, n = 2
      FROM "Purchase" p, generate_series(1, 2) n WHERE p."companyId" = ${co()}`;
    // 5,000 receipts, each paying one invoice in full.
    await prisma.$executeRaw`
      INSERT INTO "Payment" (id, "companyId", direction, number, "contactId", "contactName", amount, mode, "paidOn", "requestKey", "createdById", "updatedAt")
      SELECT 'pp' || s.id, ${co()}::text, 'RECEIVED'::"PaymentDirection", 'QR/P/' || s.rn, s."contactId", 'QA contact', 118, 'CASH'::"PaymentMode", s."invoiceDate", 'pay' || s.rn, ${P.owner.userId}::text, now()
      FROM (SELECT x.*, row_number() OVER (ORDER BY x.id) AS rn FROM "Sale" x WHERE x."companyId" = ${co()} AND x."invoiceDate" >= '2026-04-01') s WHERE s.rn <= 5000`;
    await prisma.$executeRaw`
      INSERT INTO "PaymentAllocation" (id, "companyId", "paymentId", "saleId", amount, "createdById")
      SELECT gen_random_uuid()::text, ${co()}::text, p.id, substr(p.id, 3), 118, ${P.owner.userId}::text FROM "Payment" p WHERE p."companyId" = ${co()}`;
    // 50,000 stock lines over 200 items, with balances equal to their sums.
    await prisma.$executeRaw`
      WITH i AS (SELECT array_agg(id ORDER BY id) AS a FROM "Item" WHERE "companyId" = ${co()} AND name LIKE 'QA perf %' AND name <> 'QA perf item')
      INSERT INTO "StockMovement" (id, "companyId", "itemId", "warehouseId", type, quantity, "createdAt")
      SELECT gen_random_uuid()::text, ${co()}::text, i.a[1 + g % 200], ${P.wh.id}::text, 'ADJUSTMENT'::"MovementType", CASE WHEN g % 3 = 0 THEN -1 ELSE 2 END,
        '2026-04-01'::timestamp + g * interval '4 minutes'
      FROM i, generate_series(1, 50000) g`;
    await prisma.$executeRaw`
      INSERT INTO "StockBalance" (id, "companyId", "itemId", "warehouseId", quantity, "lastMovementAt", "updatedAt")
      SELECT gen_random_uuid()::text, ${co()}::text, "itemId", ${P.wh.id}::text, SUM(quantity), max("createdAt"), now() FROM "StockMovement" WHERE "companyId" = ${co()} GROUP BY "itemId"`;
    // A bulk load leaves the planner's statistics stale until the database's own analyze runs; do it now so timings are steady.
    for (const table of ["Sale", "SaleLine", "Purchase", "PurchaseLine", "Payment", "PaymentAllocation", "StockMovement", "StockBalance"]) await prisma.$executeRawUnsafe(`ANALYZE "${table}"`);
  }, 280_000);

  afterAll(async () => {
    console.log("report times (ms, slowest of 5 runs):", JSON.stringify(times));
    await erase(co());
  }, 280_000);

  const timed = async (name: string, fn: () => Promise<ReportResult<unknown>>) => {
    let slowest = 0;
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      ok(await fn());
      slowest = Math.max(slowest, performance.now() - start);
    }
    times[name] = Math.round(slowest);
    expect(slowest, `${name} took ${Math.round(slowest)} ms`).toBeLessThan(2000);
  };
  const FY = { from: "2026-04-01", to: "2026-09-30" };

  it("builds the 50,000 lines and keeps stock balances right", async () => {
    expect(await prisma.saleLine.count({ where: { companyId: co() } })).toBeGreaterThanOrEqual(LINES);
    expect(await checkBalances(co())).toEqual([]);
  });
  it("every report answers in under 2 seconds", { timeout: 250_000 }, async () => {
    const c = await prisma.contact.findFirstOrThrow({ where: { companyId: co(), type: "CUSTOMER" } });
    await timed("R1 sales register", () => salesRegister(P.owner, FY));
    await timed("R2 purchase register", () => purchaseRegister(P.owner, FY));
    await timed("R3 GST summary", () => gstSummary(P.owner, FY));
    await timed("R4 receivables", () => receivablesAgeing(P.owner, {}));
    await timed("R5 payables", () => payablesAgeing(P.owner, {}));
    await timed("R6 statement", () => statement(P.owner, { contactId: c.id, ...FY }));
    await timed("R7 valuation", () => stockValuation(P.owner, {}));
    await timed("R8 movement", () => stockMovement(P.owner, FY));
    await timed("R9 low stock", () => lowStock(P.owner, {}));
    await timed("R10 production", () => productionOutput(P.owner, FY));
  });
  it("R1 totals at this size still add up", async () => {
    const r = ok(await salesRegister(P.owner, FY));
    expect(r.totals).toMatchObject({ count: LINES, taxable: "5000000.00", total: "5900000.00" });
    expect(r.pageCount).toBe(1000);
    expect(ok(await receivablesAgeing(P.owner, {})).totals.open).toBe("5310118.00"); // 50,001 invoices of 118 less 5,000 paid in full
  });
  it("uses the company index for R1, R2, R3, R4 and R8", async () => {
    const plan = (q: Prisma.Sql) =>
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL enable_seqscan = off`; // asks: can this query use an index on the company at all?
        const rows = await tx.$queryRaw<{ "QUERY PLAN": string }[]>(Prisma.sql`EXPLAIN ${q}`);
        return rows.map((x) => x["QUERY PLAN"]).join("\n");
      });
    const plans = await Promise.all([
      plan(Prisma.sql`SELECT count(*) FROM "Sale" s WHERE s."companyId" = ${co()} AND s.status::text = ANY(${["ISSUED", "CANCELLED"]}) AND s."invoiceDate" BETWEEN ${FY.from}::date AND ${FY.to}::date`),
      plan(Prisma.sql`SELECT count(*) FROM "Purchase" s WHERE s."companyId" = ${co()} AND s.status::text = ANY(${["RECEIVED", "CANCELLED"]}) AND s."billDate" BETWEEN ${FY.from}::date AND ${FY.to}::date`),
      plan(Prisma.sql`SELECT SUM(l.cgst) FROM "PurchaseLine" l JOIN "Purchase" p ON p.id = l."purchaseId" AND p."companyId" = ${co()} WHERE l."companyId" = ${co()} AND NOT l."gstNotClaimable"`),
      plan(Prisma.sql`SELECT count(*) FROM "Sale" s WHERE s."companyId" = ${co()} AND s.status = 'ISSUED'`),
      plan(Prisma.sql`SELECT "itemId", SUM(quantity) FROM "StockMovement" m WHERE m."companyId" = ${co()} AND m."createdAt" < now() GROUP BY "itemId"`),
    ]);
    for (const p of plans) expect(p).toMatch(/Index.*Scan[\s\S]*companyId/);
  });
  it("exports 50,000 rows as a stream, and refuses 50,001 instead of cutting them short", { timeout: 250_000 }, async () => {
    const exactly = await exportReport({ ...P.owner }, { report: "sales-register", from: "2026-04-01", to: "2026-12-31" });
    const f = ok(exactly);
    const start = performance.now();
    let lines = 0;
    let first = true;
    for await (const chunk of csvStream(f.rows)) {
      if (first) expect(chunk).toBe("\uFEFF");
      first = false;
      if (chunk.endsWith("\r\n")) lines++;
    }
    times["export 50,000 rows"] = Math.round(performance.now() - start);
    expect(lines).toBe(1 + LINES + 1); // header, rows, totals
    const all = await exportReport({ ...P.owner }, { report: "sales-register", from: "2025-01-01", to: "2026-12-31" });
    expect(all).toMatchObject({ ok: false, error: { code: "TOO_MANY_ROWS" } });
  });
});
