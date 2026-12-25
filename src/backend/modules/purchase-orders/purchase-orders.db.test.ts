import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { cancelPurchase, getPurchase, receivePurchase, savePurchaseDraft } from "@/backend/modules/purchases/service";
import { getOnOrder, getPurchaseOrder, listPurchaseOrders, makeBillFromOrder, savePurchaseOrder, setPurchaseOrderStatus } from "./service";

// Batch 13: purchase orders. Runs against the Neon test branch only.

const tag = `qa${Date.now()}`;
vi.setSystemTime(new Date("2026-12-25T06:00:00Z"));

function ok<T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
}

let companyId: string;
let owner: Ctx;
let itemId: string;
let supplierId: string;

beforeAll(async () => {
  const company = await prisma.company.create({ data: { name: `QA orders ${tag}`, gstRegistration: "REGULAR", stateCode: "27", taxId: "27AAAAA0000A1Z5", addressLine: "1 QA Road", city: "Pune", pincode: "411001" } });
  companyId = company.id;
  const user = await prisma.user.create({ data: { name: "QA owner", email: `${tag}-po@moppo.test`, passwordHash: "x" } });
  await prisma.membership.create({ data: { userId: user.id, companyId, role: "OWNER" } });
  owner = { companyId, userId: user.id, source: "USER" };
  await prisma.warehouse.create({ data: { companyId, name: "Main Store", isDefault: true } });
  const kindId = (await prisma.itemKind.create({ data: { companyId, name: "Goods", tracksStock: true, canBuy: true, canSell: true } })).id;
  const unitId = (await prisma.unit.create({ data: { companyId, name: "Piece", wholeNumbers: true } })).id;
  itemId = (await prisma.item.create({ data: { companyId, kindId, unitId, unit: "Piece", sku: "QA-P-1", name: "QA lamp", hsn: "9405", taxRate: "18", salePrice: "100", costPrice: "50" } })).id;
  supplierId = (await prisma.contact.create({ data: { companyId, type: "SUPPLIER", name: `QA supplier ${tag}`, taxId: "27AAAAA0000A1Z5" } })).id;
});

describe("purchase orders", () => {
  it("order 100, bill 60, then 40; cancelling the second gives 40 back", async () => {
    const made = ok(await savePurchaseOrder(owner, { supplierId, orderDate: "2026-12-01", expectedDate: "2026-12-10", lines: [{ itemId, quantity: "100", rate: "10" }], requestId: randomUUID() })).order!;
    expect(made.number).toMatch(/^PO\/2026-27\/\d{4}$/);
    ok(await setPurchaseOrderStatus(owner, { id: made.id, version: made.version, status: "SENT" }));
    const view = async () => ok(await getPurchaseOrder(owner, made.id));
    const state = async () => { const o = await view(); return [o.lines[0].received, o.lines[0].left, o.late]; };
    expect(await state()).toEqual(["0", "100", true]);
    expect(ok(await listPurchaseOrders(owner, { status: "late" })).rows.map((r) => r.id)).toEqual([made.id]);
    expect(ok(await getOnOrder(owner, itemId)).quantity).toBe("100");

    const press = async () => ok(await makeBillFromOrder(owner, { id: made.id, version: (await view()).version }));
    const version = (await view()).version;
    const [a, b] = (await Promise.all([1, 2].map(() => makeBillFromOrder(owner, { id: made.id, version })))).map(ok);
    expect(a.purchaseId).toBe(b.purchaseId);
    let bill = ok(await getPurchase(owner, a.purchaseId));
    expect([bill.lines[0].quantity, bill.billNo, bill.order?.id]).toEqual(["100", "", made.id]);
    expect((await receivePurchase(owner, { id: bill.id, version: bill.version })).ok).toBe(false); // no bill number yet

    // The supplier sent 60: editing the draft keeps the link to the order.
    bill = ok(await savePurchaseDraft(owner, { id: bill.id, version: bill.version, supplierId, billNo: `A-${tag}`, billDate: "2026-12-20", lines: [{ itemId, quantity: "60", rate: "10" }] })).purchase!;
    ok(await receivePurchase(owner, { id: bill.id, version: bill.version }));
    expect(await state()).toEqual(["60", "40", true]);
    expect((await setPurchaseOrderStatus(owner, { id: made.id, version: (await view()).version, status: "CANCELLED" })).ok).toBe(false);

    let second = ok(await getPurchase(owner, (await press()).purchaseId));
    expect(second.lines[0].quantity).toBe("40");
    second = ok(await savePurchaseDraft(owner, { id: second.id, version: second.version, supplierId, billNo: `B-${tag}`, billDate: "2026-12-21", lines: [{ itemId, quantity: "40", rate: "10" }] })).purchase!;
    const received = ok(await receivePurchase(owner, { id: second.id, version: second.version })).purchase;
    expect(await state()).toEqual(["100", "0", false]);
    ok(await cancelPurchase(owner, { id: received.id, version: received.version, reason: "qa wrong bill" }));
    expect(await state()).toEqual(["60", "40", true]);
  });
});
