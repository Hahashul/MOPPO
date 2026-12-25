import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { todayIst } from "@/backend/modules/payments/schema";
import { createNote } from "@/backend/modules/notes/service";
import { listPurchases } from "@/backend/modules/purchases/service";
import * as reports from "@/backend/modules/reports/service";
import { amendInvoice, issueInvoice, listSales, saveSaleDraft } from "@/backend/modules/sales/service";
import { postAdjustment } from "@/backend/modules/stock/service";
import { addDays } from "./range";
import type { CardData, CardId, Dashboard } from "./schema";
import { getDashboard } from "./service";

vi.mock("@/backend/modules/reports/service", async (original) => {
  const real = await original<typeof import("@/backend/modules/reports/service")>();
  return { ...real, stockValuation: vi.fn(real.stockValuation) };
});

// Runs against the Neon test branch only (test/db-setup.ts). Test data is named QA.

const tag = `qa${Date.now()}`;
const today = todayIst();
const old = addDays(today, -40); // past the default due days, so overdue
const SUPPLIER = `QA SECRETSUPPLIER ${tag}`;

async function makeCompany(label: string) {
  const company = await prisma.company.create({ data: { name: `QA ${label} ${tag}`, gstRegistration: "REGULAR", stateCode: "27", taxId: "27AAAAA0000A1Z5" } });
  const member = async (who: string, role: "OWNER" | "ADMIN" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${who}`, email: `${tag}-${label}-${who}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role } });
    return { companyId: company.id, userId: user.id, source: "USER" };
  };
  await prisma.warehouse.create({ data: { companyId: company.id, name: "Main Store", isDefault: true } });
  return { company, owner: await member("owner", "OWNER"), admin: await member("admin", "ADMIN"), staff: await member("staff", "STAFF") };
}
type Co = Awaited<ReturnType<typeof makeCompany>>;

let A: Co;
let B: Co; // a new company with nothing in it
let costed: string;
let first: { id: string; version: number; contactId: string };

const ok = <T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T => {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
};
const board = async (ctx: Ctx, view?: string) => ok(await getDashboard(ctx, view ? { view } : {}));
const ids = (b: Dashboard) => b.cards.map((c) => c.id);
const card = <K extends CardId>(b: Dashboard, id: K) => {
  const c = b.cards.find((x) => x.id === id);
  if (!c?.ok) throw new Error(`card ${id} missing or failed`);
  return c.data as CardData[K];
};

async function draft(ctx: Ctx, contactId: string, itemId: string, quantity: string, invoiceDate = today) {
  const r = ok(await saveSaleDraft(ctx, { contactId, invoiceDate, lines: [{ itemId, quantity }], requestId: randomUUID(), note: "" }));
  return r.sale!;
}
async function issue(ctx: Ctx, contactId: string, itemId: string, quantity: string, invoiceDate = today) {
  const s = await draft(ctx, contactId, itemId, quantity, invoiceDate);
  return ok(await issueInvoice(ctx, { id: s.id, version: s.version })).sale;
}

beforeAll(async () => {
  [A, B] = [await makeCompany("dash-a"), await makeCompany("dash-b")];
  const co = A.company.id;
  const kind = await prisma.itemKind.create({ data: { companyId: co, name: "Product", tracksStock: true, canSell: true, canBuy: true } });
  const unit = await prisma.unit.create({ data: { companyId: co, name: "Piece", wholeNumbers: true } });
  const item = (name: string, costPrice: string) =>
    prisma.item.create({
      data: { companyId: co, kindId: kind.id, unitId: unit.id, unit: "Piece", sku: `QA-${name}`, name: `QA ${name} ${tag}`, hsn: "9405", taxRate: "18", salePrice: "100", costPrice, reorderLevel: "100" },
    });
  costed = (await item("costed", "40")).id;
  const free = (await item("nocost", "0")).id;
  for (const id of [costed, free]) ok(await postAdjustment(A.owner, { itemId: id, direction: "IN", quantity: "20", note: "qa start", requestId: randomUUID() }));
  const customer = await prisma.contact.create({ data: { companyId: co, type: "CUSTOMER", name: `QA customer ${tag}`, taxId: "27AAAAA0000A1Z5" } });
  const supplier = await prisma.contact.create({ data: { companyId: co, type: "SUPPLIER", name: SUPPLIER } });
  await prisma.purchase.create({
    data: {
      companyId: co, status: "RECEIVED", number: "QP/1", supplierId: supplier.id, supplierName: SUPPLIER, billNo: "B1", billDate: new Date(old), supplyType: "INTRA",
      subtotal: "7777.77", cgst: "0", sgst: "0", igst: "0", roundOff: "0", total: "7777.77", companyGstRegistration: "REGULAR", requestKey: `p-${tag}`, createdById: A.owner.userId,
    },
  });
  const s = await issue(A.owner, customer.id, costed, "2"); // 236.00, cost 80
  first = { id: s.id, version: s.version, contactId: customer.id };
  await issue(A.owner, customer.id, free, "1"); // 118.00, no cost: left out of profit
  await issue(A.staff, customer.id, costed, "1"); // 118.00, cost 40
  vi.setSystemTime(new Date(`${old}T06:00:00Z`)); // issued back then: that GST month is closed now
  await issue(A.owner, customer.id, costed, "1", old); // 118.00, overdue
  vi.useRealTimers();
  await draft(A.owner, customer.id, costed, "1");
  await draft(A.staff, customer.id, costed, "1");
});

describe("getDashboard", () => {
  it("shows each role its own cards, all loaded", async () => {
    const [owner, work, admin, staff] = [await board(A.owner), await board(A.owner, "work"), await board(A.admin), await board(A.staff, "work")];
    expect(ids(owner)).toEqual(["overdue", "sales", "collected", "gross-profit", "sales-collections", "top-customers", "receive-pay", "stock-value"]);
    expect(ids(admin)).toEqual(["overdue", "bills-to-pay", "draft-invoices", "sales-collections", "low-stock", "chase"]);
    expect(ids(work)).toEqual(ids(admin));
    expect(ids(staff)).toEqual(["my-invoices", "my-drafts", "my-recent", "low-stock"]);
    for (const b of [owner, work, admin, staff]) expect(b.cards.filter((c) => !c.ok)).toEqual([]);
  });

  it("never gives staff cost, margin, supplier or company totals", async () => {
    const staff = await board(A.staff);
    const text = JSON.stringify(staff);
    expect(text).not.toContain("SECRETSUPPLIER");
    expect(text).not.toContain("7777");
    expect(text).not.toContain("472.00"); // the company's sales today
    expect(text).not.toMatch(/"\w*(cost|margin|profit)\w*":/i); // no such field
    expect(card(staff, "my-invoices")).toMatchObject({ count: 1, total: "118.00" });
    expect(card(staff, "my-drafts").count).toBe(1);
    expect(card(staff, "my-recent").rows).toHaveLength(2);
  });

  it("figures equal the pages they open", async () => {
    const owner = await board(A.owner);
    const register = ok(await reports.salesRegister(A.owner, { from: owner.range.from, to: owner.range.to }));
    expect(card(owner, "sales").total).toBe("472.00");
    expect(register.totals.total).toBe("472.00");
    const overdue = ok(await listSales(A.owner, { due: "overdue" }));
    expect(card(owner, "overdue")).toMatchObject({ count: overdue.total, amount: "118.00" });
    expect(overdue.total).toBe(1);
    expect(ok(await listSales(A.staff, { mine: "1" })).total).toBe(2);
    expect(ok(await listPurchases(A.admin, { due: "overdue" })).total).toBe(1);
    expect(card(await board(A.admin), "bills-to-pay")).toMatchObject({ count: 1, late: 1, amount: "7777.77" });
    expect(owner.headline.map((p) => p.text).join("")).toContain("₹472");
  });

  it("works profit from the cost saved on the invoice, not today's cost", async () => {
    const before = card(await board(A.owner), "gross-profit");
    expect(before).toMatchObject({ amount: "180.00", marginPercent: 60, covered: 2, invoices: 3 });
    await prisma.item.update({ where: { id: costed }, data: { costPrice: "90" } });
    expect(card(await board(A.owner), "gross-profit").amount).toBe("180.00");
    // Amended to 3 pieces: sales 300, the first-saved cost 40 each.
    ok(await amendInvoice(A.owner, { ...first, reason: "qa more", note: "", lines: [{ itemId: costed, quantity: "3" }] }));
    expect(card(await board(A.owner), "gross-profit")).toMatchObject({ amount: "240.00", covered: 2, invoices: 3 });
  });

  it("the profit card equals the profit report, net of notes; a damaged return stays a loss", async () => {
    const figures = async () => {
      const b = await board(A.owner);
      const r = ok(await reports.profitReport(A.owner, { from: b.range.from, to: b.range.to }));
      const c = card(b, "gross-profit");
      expect(c).toMatchObject({ amount: r.totals.profit, marginPercent: r.totals.marginPercent, invoices: r.totals.invoices, covered: r.totals.invoices - r.totals.leftOut });
      for (const list of [r.byMonth, r.byItem, r.byCustomer]) expect(list.reduce((a, x) => a + Number(x.profit), 0).toFixed(2)).toBe(r.totals.profit);
      return r.totals;
    };
    const s = await issue(A.owner, first.contactId, costed, "4"); // sales 400, cost 4 x 90
    const before = await figures();
    expect(before.leftOut).toBe(1);
    ok(await createNote(A.owner, {
      saleId: s.id, saleVersion: s.version, kind: "SALE_CREDIT", date: today, reason: "qa return", requestId: randomUUID(),
      lines: [{ lineNo: 1, good: "1", damaged: "1", amount: "" }],
    }));
    const after = await figures();
    expect(Number(after.sales) - Number(before.sales)).toBe(-200);
    expect(Number(after.cost) - Number(before.cost)).toBe(-90); // only the good piece gives its cost back
    expect((await reports.profitReport(A.admin, {})).ok).toBe(true); // {} is the financial year, not the card's month
    expect(await reports.profitReport(A.staff, {})).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });

  it("a card that fails leaves the others", async () => {
    vi.mocked(reports.stockValuation).mockRejectedValueOnce(new Error("qa boom"));
    const owner = await board(A.owner);
    expect(owner.cards.filter((c) => !c.ok).map((c) => c.id)).toEqual(["stock-value"]);
  });

  it("another company sees none of it", async () => {
    const b = await board(B.owner);
    expect(b.isNew).toBe(true);
    expect(card(b, "sales").total).toBe("0.00");
    expect(card(b, "overdue").count).toBe(0);
    expect(JSON.stringify(b)).not.toContain(SUPPLIER);
    expect(card(await board(B.staff), "my-recent").rows).toEqual([]);
  });

  it("trends gross profit in the Sales buckets, null and not zero without a cost", async () => {
    const yesterday = addDays(today, -1);
    const free = await prisma.item.findFirstOrThrow({ where: { companyId: A.company.id, sku: "QA-nocost" } });
    await issue(A.owner, first.contactId, free.id, "1", yesterday);
    const b = ok(await getDashboard(A.owner, { range: "today" }));
    const profit = card(b, "gross-profit");
    expect(profit.last14).toBe(true);
    expect(profit.points.map((p) => p.date)).toEqual(card(b, "sales").points.map((p) => p.date));
    expect(profit.points.at(-1)).toEqual({ date: today, value: profit.amount });
    expect(profit.points.at(-2)).toEqual({ date: yesterday, value: null });
    expect(card(b, "sales").points.at(-2)!.value).toBe("118.00");

    const months = card(ok(await getDashboard(A.owner, { from: addDays(today, -60), to: today })), "gross-profit");
    expect(months.points.every((p) => p.date.length === 7)).toBe(true);
    const sum = months.points.reduce((a, p) => a + Number(p.value ?? 0), 0);
    expect(sum.toFixed(2)).toBe(months.amount);

    expect(card(await board(B.owner), "gross-profit").points.every((p) => p.value === null)).toBe(true);
  });
});
