import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getSession } from "@/backend/auth/session";
import { listRecordActivity } from "@/backend/database/audit";
import { prisma } from "@/backend/database/db";
import { authorize, RULES, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { setContactActiveAction } from "@/backend/modules/contacts/actions";
import { setItemActiveAction } from "@/backend/modules/items/actions";
import { getItem, listItems, updateItem } from "@/backend/modules/items/service";
import { allocatePayment, contactBalance, getPayment, listOpenDocuments, listPayments, recordPayment } from "@/backend/modules/payments/service";
import { completeOrder, createOrder, createRecipe, getOrder, listOrders, previewCompletion, updateOrderQuantity } from "@/backend/modules/production/service";
import {
  cancelPurchase, copyPurchase, discardDraft, getPurchase, getSupplierSummary, listPurchases, receivePurchase,
  savePurchaseDraft, searchPurchaseItems, searchSuppliers,
} from "@/backend/modules/purchases/service";
import { getItemLedger, listStock, postAdjustment } from "@/backend/modules/stock/service";

// Runs against the Neon test branch only (test/db-setup.ts). Each run makes its own QA company.

vi.mock("@/backend/auth/session", () => ({ getSession: vi.fn(), createSession: vi.fn(), destroySession: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const tag = `qa${Date.now()}`;
const GSTIN = "27AAAAA0000A1Z5"; // made-up, valid format
const COST = "777.77";

type Role = "OWNER" | "ADMIN" | "STAFF";

async function makeCompany() {
  const company = await prisma.company.create({ data: { name: `QA roles ${tag}`, gstRegistration: "REGULAR", stateCode: "27", taxId: GSTIN } });
  const member = async (role: Role): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${role}`, email: `${tag}-${role}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role } });
    return { companyId: company.id, userId: user.id, source: "USER" };
  };
  await prisma.warehouse.create({ data: { companyId: company.id, name: "Main Store", isDefault: true } });
  const material = await prisma.itemKind.create({ data: { companyId: company.id, name: "Material", canBuy: true, canBeInBom: true } });
  const product = await prisma.itemKind.create({ data: { companyId: company.id, name: "Product", canBeProduced: true } });
  const unit = await prisma.unit.create({ data: { companyId: company.id, name: "Kilogram" } });
  let n = 0;
  const item = (kindId = material.id, costPrice = "0") =>
    prisma.item.create({
      data: { companyId: company.id, kindId, unitId: unit.id, unit: "Kilogram", sku: `QA-R${++n}`, name: `QA roles item ${n}`, taxRate: "18", costPrice },
    });
  const supplier = await prisma.contact.create({ data: { companyId: company.id, type: "SUPPLIER", name: `QA supplier ${tag}`, taxId: GSTIN } });
  return { company, material, product, unit, item, supplier, OWNER: await member("OWNER"), ADMIN: await member("ADMIN"), STAFF: await member("STAFF") };
}

let A: Awaited<ReturnType<typeof makeCompany>>;
beforeAll(async () => {
  A = await makeCompany();
});

const ok = <T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T => {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
};

// The fixtures are dated December 2026: pin "today" so their GST month stays open.
vi.setSystemTime(new Date("2026-12-25T06:00:00Z"));

describe("who can do what", () => {
  const all: Role[] = ["OWNER", "ADMIN", "STAFF"];
  const managers: Role[] = ["OWNER", "ADMIN"];
  // Every action in RULES needs a line here: a new rule without one fails the first expect.
  const table: Record<Action, Role[]> = {
    "stock.read": all, "stock.adjust": all, "stock.opening": managers, "stock.reverse": managers,
    "company.read": all, "company.update": managers, "company.delete": ["OWNER"],
    "po.read": managers, "po.save": managers,
    "purchase.read": managers, "purchase.save": managers, "purchase.receive": managers, "purchase.discard": managers,
    "purchase.copy": managers, "purchase.cancel": managers,
    "quotation.read": all, "quotation.save": all,
    "challan.read": all, "challan.save": all, "eway.save": all,
    "sale.read": all, "sale.save": all, "sale.issue": all, "sale.amend": all, "sale.discard": all, "sale.cancel": managers,
    "note.read": all, "note.save": managers, "note.cancel": managers, "return.save": managers, "opening.read": all, "opening.save": managers,
    "payment.read": all, "payment.record": all, "payment.allocate": all, "payment.unallocate": managers, "payment.cancel": managers, "payment.refund": managers, "payment.setoff": managers,
    "money.read": managers, "money.write": managers, "money.pick": all,
    "report.basic": all, "report.full": managers,
    "production.read": all, "recipe.save": all, "recipe.deactivate": managers,
    "order.save": all, "order.complete": all, "order.discard": all, "order.cancel": managers,
    "people.manage": ["OWNER"],
  };

  it("allows exactly the roles in the table", async () => {
    expect(Object.keys(table).sort()).toEqual(Object.keys(RULES).sort());
    for (const [action, allowed] of Object.entries(table) as [Action, Role[]][]) {
      for (const role of all) {
        const got = await authorize(A[role], action).then(() => true, (e) => (e.error.code === "FORBIDDEN" ? false : Promise.reject(e)));
        expect([action, role, got]).toEqual([action, role, allowed.includes(role)]);
      }
    }
    await expect(authorize({ ...A.OWNER, source: "AGENT", agentId: "moppo" }, "people.manage")).rejects.toThrow("Only an owner can manage people.");
  });

  it("refuses archive and restore by staff", async () => {
    const item = await A.item();
    vi.mocked(getSession).mockResolvedValue({ ...A.STAFF, companyName: "QA", role: "STAFF" } as never);
    for (const isActive of [false, true]) {
      expect(await setItemActiveAction(item.id, isActive)).toHaveProperty("errors");
      expect(await setContactActiveAction(A.supplier.id, isActive)).toHaveProperty("errors");
    }
    expect((await prisma.item.findUniqueOrThrow({ where: { id: item.id } })).isActive).toBe(true);
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: A.supplier.id } })).isActive).toBe(true);
  });
});

describe("costs stay on the server", () => {
  it("sends staff no cost and nothing about suppliers, and the owner all of it", async () => {
    const part = await A.item(A.material.id, COST);
    const made = await A.item(A.product.id);
    ok(await postAdjustment(A.OWNER, { itemId: part.id, direction: "IN", quantity: "5", note: "qa stock", requestId: randomUUID() }));
    ok(await createRecipe(A.STAFF, { requestId: randomUUID(), outputItemId: made.id, outputQuantity: "1", lines: [{ itemId: part.id, quantity: "1" }] }));
    const bill = ok(await savePurchaseDraft(A.OWNER, {
      supplierId: A.supplier.id, billNo: `QR-${tag}`, billDate: "2026-12-01", requestId: randomUUID(), lines: [{ itemId: part.id, quantity: "1", rate: COST }],
    })).purchase!;
    ok(await receivePurchase(A.OWNER, { id: bill.id, version: bill.version }));
    const paid = ok(await recordPayment(A.OWNER, {
      direction: "PAID", contactId: A.supplier.id, amount: COST, mode: "CASH", paidOn: "2026-12-02", requestId: randomUUID(), allocations: [],
    })).payment!;

    const draft = ok(await createOrder(A.STAFF, { requestId: randomUUID(), outputItemId: made.id, quantity: "1" })).order!;
    const reads = async (who: Role) => {
      const ctx = A[who], co = A.company.id, costs = who !== "STAFF";
      return [
        await listItems(co, {}, costs), await getItem(co, part.id, costs), await listRecordActivity(co, "Item", part.id, 10, costs),
        await listStock(ctx, {}), await getItemLedger(ctx, { itemId: part.id }),
        await getOrder(ctx, { id: draft.id }), await listOrders(ctx), await previewCompletion(ctx, { id: draft.id }),
        await contactBalance(ctx, { contactId: A.supplier.id }), await listPayments(ctx, {}),
      ];
    };
    const costKeys = /"(costPrice|unitCost|componentCost|estimatedCost|lineCost|payable)":(?!null)/;

    const staff = [
      ...(await reads("STAFF")),
      await updateOrderQuantity(A.STAFF, { id: draft.id, version: draft.version, quantity: "2" }),
      await completeOrder(A.STAFF, { id: draft.id, version: draft.version + 1, dryRun: true }),
      await completeOrder(A.STAFF, { id: draft.id, version: draft.version + 1 }),
      await getOrder(A.STAFF, { id: draft.id }), await listOrders(A.STAFF), await listStock(A.STAFF, {}), await getItemLedger(A.STAFF, { itemId: part.id }),
    ];
    for (const r of staff) if (r && "ok" in r) expect(r.ok).toBe(true);
    const sent = JSON.stringify(staff);
    expect(sent).not.toContain("777.77");
    expect(sent).not.toMatch(costKeys);

    const owner = JSON.stringify(await reads("OWNER"));
    expect(owner).toContain("777.77");
    expect(owner).toMatch(costKeys);

    const supplierClosed = { ok: false, error: { code: "FORBIDDEN", message: "Only an owner or admin can see payments to suppliers." } };
    const again = { direction: "PAID", contactId: A.supplier.id, amount: "1", mode: "CASH", paidOn: "2026-12-02", requestId: randomUUID(), allocations: [] };
    for (const dryRun of [true, false]) {
      expect(await recordPayment(A.STAFF, { ...again, dryRun })).toEqual(supplierClosed);
      expect(await allocatePayment(A.STAFF, { id: paid.id, version: paid.version, allocations: [{ documentId: bill.id, amount: "1" }], dryRun })).toEqual(supplierClosed);
    }
    expect(await getPayment(A.STAFF, { id: paid.id })).toEqual(supplierClosed);
    expect(await listOpenDocuments(A.STAFF, { direction: "PAID", contactId: A.supplier.id })).toEqual(supplierClosed);
    expect(await listPayments(A.STAFF, { direction: "PAID" })).toEqual(supplierClosed);

    const closed = { ok: false, error: { code: "FORBIDDEN", message: "Only an owner or admin can open purchases." } };
    const ref = { id: bill.id, version: bill.version };
    for (const r of [
      await savePurchaseDraft(A.STAFF, { supplierId: A.supplier.id, billNo: "QR-x", billDate: "2026-12-01", requestId: randomUUID(), lines: [{ itemId: part.id, quantity: "1", rate: "1" }] }),
      await receivePurchase(A.STAFF, ref), await discardDraft(A.STAFF, ref), await copyPurchase(A.STAFF, { id: bill.id, requestId: randomUUID() }),
      await getPurchase(A.STAFF, bill.id), await getSupplierSummary(A.STAFF, A.supplier.id), await listPurchases(A.STAFF, {}),
      await searchSuppliers(A.STAFF, {}), await searchPurchaseItems(A.STAFF, {}),
    ]) expect(r).toEqual(closed);
    expect(await cancelPurchase(A.STAFF, { ...ref, reason: "qa no" })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });

  it("hides a bill's stock note (supplier and bill number) from staff", async () => {
    const part = await A.item();
    const billNo = `QN-${tag}`;
    const bill = ok(await savePurchaseDraft(A.OWNER, {
      supplierId: A.supplier.id, billNo, billDate: "2026-12-01", requestId: randomUUID(), lines: [{ itemId: part.id, quantity: "1", rate: "1" }],
    })).purchase!;
    const received = ok(await receivePurchase(A.OWNER, { id: bill.id, version: bill.version })).purchase!;
    ok(await cancelPurchase(A.OWNER, { id: bill.id, version: received.version, reason: "qa wrong bill" }));
    const notes = async (who: Role) => ok(await getItemLedger(A[who], { itemId: part.id })).lines.map((l) => l.note);
    expect(await notes("STAFF")).toEqual([null, null]);
    expect(await notes("OWNER")).toEqual([`Cancelled bill ${received.number}`, `Bill ${billNo} from ${A.supplier.name}`]);
  });

  it("ignores a cost price sent by staff, also after a bill was received in between", async () => {
    const item = await A.item(A.material.id, "10");
    const values = {
      name: `${item.name} renamed`, sku: item.sku, hsn: "", kindId: item.kindId, unitId: item.unitId, taxRate: "18", salePrice: "0", costPrice: "999", reorderLevel: "0",
    };
    await prisma.item.update({ where: { id: item.id }, data: { costPrice: "12" } }); // as a received bill would
    expect(await updateItem(A.company.id, item.id, values, {}, A.STAFF.userId)).toMatchObject({ ok: true });
    const after = await prisma.item.findUniqueOrThrow({ where: { id: item.id } });
    expect([after.name, after.costPrice.toString()]).toEqual([values.name, "12"]);
  });
});
