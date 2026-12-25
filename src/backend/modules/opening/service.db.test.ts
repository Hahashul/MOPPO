import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { getDashboard } from "@/backend/modules/dashboard/service";
import { createSupplierReturn } from "@/backend/modules/notes/supplier";
import { allocatePayment, contactBalance, getPayment, listOpenDocuments, recordPayment } from "@/backend/modules/payments/service";
import { cancelPurchase, getPurchase, listPurchases, receiveNewPurchase, receivePurchase, savePurchaseDraft } from "@/backend/modules/purchases/service";
import { gstSummary, statement } from "@/backend/modules/reports/service";
import { listSales } from "@/backend/modules/sales/service";
import { postOpeningStock } from "@/backend/modules/stock/service";
import { cancelOpeningDue, listOpeningDues, saveOpeningDues, updateOpeningDue } from "./service";

// Runs against the Neon test branch only. Each run makes its own QA company.

const tag = `qa${Date.now()}`;
vi.setSystemTime(new Date("2026-12-25T06:00:00Z")); // the fixtures are dated 2026

function ok<T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
}
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "OK" : r.error?.code);

let companyId: string;
let owner: Ctx;
let staff: Ctx;
let unitId: string;
let kindId: string;
let n = 0;

beforeAll(async () => {
  const company = await prisma.company.create({ data: { name: `QA opening ${tag}`, gstRegistration: "REGULAR", stateCode: "27", taxId: "27AAAAA0000A1Z5" } });
  companyId = company.id;
  const member = async (role: "OWNER" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${role}`, email: `${tag}-open-${role}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId, role } });
    return { companyId, userId: user.id, source: "USER" };
  };
  owner = await member("OWNER");
  staff = await member("STAFF");
  await prisma.warehouse.create({ data: { companyId, name: "Main Store", isDefault: true } });
  kindId = (await prisma.itemKind.create({ data: { companyId, name: "Material", tracksStock: true, canBuy: true } })).id;
  unitId = (await prisma.unit.create({ data: { companyId, name: "Piece", wholeNumbers: true } })).id;
});

const item = () =>
  prisma.item.create({ data: { companyId, kindId, unitId, unit: "Piece", sku: `QA-O-${++n}`, name: `QA part ${n}`, hsn: "9405", taxRate: "18", costPrice: "50" } });
const contact = (type: "CUSTOMER" | "SUPPLIER") => prisma.contact.create({ data: { companyId, type, name: `QA ${type} ${tag} ${++n}` } });
const onHand = async (itemId: string) => (await prisma.stockBalance.findFirst({ where: { itemId } }))?.quantity.toString() ?? "0";
const costOf = async (id: string) => (await prisma.item.findFirstOrThrow({ where: { id } })).costPrice.toString();
const newBill = (supplierId: string, lines: { itemId: string; quantity: string; rate: string }[], billDate = "2026-04-01") => ({
  supplierId, billNo: `QO-${tag}-${++n}`, billDate, lines, requestId: randomUUID(),
});
/** Statement closing = what is open less unused money, on one side. */
const agrees = async (contactId: string, side: "receivable" | "payable") => {
  const balance = ok(await contactBalance(owner, { contactId }))[side]!;
  const s = ok(await statement(owner, { contactId, from: "2026-04-01", to: "2026-12-31" }));
  expect(Number(s.totals.closing)).toBeCloseTo(Number(balance.net), 2);
  return Number(balance.net);
};

describe("an old bill already in the opening stock", () => {
  it("asks per line, moves no stock for yes, and a return still takes it out", async () => {
    const [counted, fresh] = [await item(), await item()];
    ok(await postOpeningStock(owner, { rows: [{ itemId: counted.id, quantity: "10" }] }));
    const supplier = await contact("SUPPLIER");
    const draft = ok(await savePurchaseDraft(owner, newBill(supplier.id, [{ itemId: counted.id, quantity: "4", rate: "100" }, { itemId: fresh.id, quantity: "2", rate: "100" }]))).purchase!;
    const at = { id: draft.id, version: draft.version };

    const dry = ok(await receivePurchase(owner, { ...at, dryRun: true }));
    expect(dry.lines.map((l) => [!!l.openingDate, l.alreadyCounted])).toEqual([[true, false], [false, false]]);
    expect(await receivePurchase(owner, at)).toMatchObject({ ok: false, error: { code: "ANSWER_NEEDED", details: { "lines.0.alreadyCounted": expect.any(String) } } });
    expect(code(await receivePurchase(owner, { ...at, alreadyCounted: [{ lineNo: 2, counted: true }] }))).toBe("INVALID_INPUT");

    const done = ok(await receivePurchase(owner, { ...at, alreadyCounted: [{ lineNo: 1, counted: true }] }));
    expect(done.purchase.lines.map((l) => l.alreadyCounted)).toEqual([true, false]);
    expect([await onHand(counted.id), await onHand(fresh.id)]).toEqual(["10", "2"]);
    expect([await costOf(counted.id), await costOf(fresh.id)]).toEqual(["50", "100"]);

    const bill = ok(await getPurchase(owner, draft.id));
    const note = ok(
      await createSupplierReturn(owner, { purchaseId: draft.id, purchaseVersion: bill.version, date: "2026-12-25", reason: "qa broken", requestId: randomUUID(), lines: [{ lineNo: 1, quantity: "1" }] })
    ).note!;
    expect(note.lines[0]).toMatchObject({ condition: "GOOD", unitCost: "100" });
    expect(await onHand(counted.id)).toBe("9");

    // Cancelling a counted bill takes no stock out.
    const second = ok(await receiveNewPurchase(owner, { draft: newBill(supplier.id, [{ itemId: counted.id, quantity: "4", rate: "100" }]), alreadyCounted: [{ lineNo: 1, counted: true }] })).purchase!;
    ok(await cancelPurchase(owner, { id: second.id, version: second.version, reason: "qa wrong" }));
    expect(await onHand(counted.id)).toBe("9");
  });

  it("save and receive: a preview or a refusal leaves no draft, and a retry gives the same bill", async () => {
    const it_ = await item();
    ok(await postOpeningStock(owner, { rows: [{ itemId: it_.id, quantity: "1" }] }));
    const supplier = await contact("SUPPLIER");
    const draft = newBill(supplier.id, [{ itemId: it_.id, quantity: "3", rate: "10" }]);
    const bills = () => prisma.purchase.count({ where: { supplierId: supplier.id } });

    const dry = ok(await receiveNewPurchase(owner, { draft, dryRun: true }));
    expect(dry.purchase).toBeNull();
    expect(dry.lines[0].openingDate).not.toBeNull();
    expect(await bills()).toBe(0);
    expect(code(await receiveNewPurchase(owner, { draft }))).toBe("ANSWER_NEEDED");
    expect(await bills()).toBe(0);
    expect(code(await receiveNewPurchase(staff, { draft }))).toBe("FORBIDDEN");

    const input = { draft, alreadyCounted: [{ lineNo: 1, counted: false }] };
    const done = ok(await receiveNewPurchase(owner, input));
    expect(done.purchase!.status).toBe("RECEIVED");
    expect(ok(await receiveNewPurchase(owner, input))).toMatchObject({ replayed: true, purchase: { id: done.purchase!.id } });
    expect([await bills(), await onHand(it_.id)]).toEqual([1, "4"]);
  });
});

describe("old balances", () => {
  it("saves all rows or none, is paid in part, locks while paid, and stays out of sales and GST", async () => {
    const [customer, supplier] = [await contact("CUSTOMER"), await contact("SUPPLIER")];
    const gst = async () => ok(await gstSummary(owner, { from: "2026-04-01", to: "2026-12-25" })).totals;
    const before = await gst();
    const row = { contactId: customer.id, billNo: "QA-OLD-1", billDate: "2026-03-01", amount: "1000" };
    const save = { requestId: randomUUID(), direction: "RECEIVED" as const, rows: [row] };

    const bad = await saveOpeningDues(owner, { ...save, rows: [row, { ...row, contactId: supplier.id }, { ...row, billNo: "qa-old-1" }] });
    expect(bad).toMatchObject({ ok: false, error: { details: { "1": expect.any(String), "2": expect.any(String) } } });
    expect(code(await saveOpeningDues(staff, save))).toBe("FORBIDDEN");
    expect(ok(await saveOpeningDues(owner, { ...save, dryRun: true })).rows).toEqual([]);
    const [due] = ok(await saveOpeningDues(owner, save)).rows;
    expect(due).toMatchObject({ due: "1000", overdue: true, can: { change: true, cancel: true } });
    expect(ok(await saveOpeningDues(owner, save))).toMatchObject({ replayed: true, rows: [{ id: due.id }] });
    expect(code(await saveOpeningDues(owner, { ...save, requestId: randomUUID() }))).toBe("DUPLICATE_BILL");

    const open = ok(await listOpenDocuments(staff, { direction: "RECEIVED", contactId: customer.id })).documents;
    expect(open).toMatchObject([{ documentId: due.id, documentType: "OPENING", number: "QA-OLD-1", due: "1000" }]);
    const paid = ok(
      await recordPayment(staff, { requestId: randomUUID(), direction: "RECEIVED", contactId: customer.id, amount: "500", mode: "CASH", paidOn: "2026-12-20", allocations: [{ documentId: due.id, amount: "300" }] })
    ).payment!;
    expect(paid.allocations).toMatchObject([{ documentType: "OPENING", documentId: due.id, documentNumber: "QA-OLD-1", documentDue: "700" }]);
    expect(await agrees(customer.id, "receivable")).toBeCloseTo(500, 2); // 700 open less 200 unused

    expect(code(await updateOpeningDue(owner, { ...row, id: due.id, version: due.version, amount: "900" }))).toBe("HAS_PAYMENTS");
    expect(code(await cancelOpeningDue(owner, { id: due.id, version: due.version, reason: "qa wrong" }))).toBe("HAS_PAYMENTS");
    expect(code(await allocatePayment(staff, { id: paid.id, version: paid.version, allocations: [{ documentId: due.id, amount: "10" }] }))).toBe("DUPLICATE_LINE");
    expect(ok(await getPayment(owner, { id: paid.id })).allocated).toBe("300");

    expect(ok(await listSales(owner, { due: "overdue" }))).toMatchObject({ total: 0, oldBalances: 1 });
    const cards = ok(await getDashboard(owner, {})).cards;
    expect(cards.find((c) => c.id === "overdue")).toMatchObject({ data: { count: 1, amount: "700.00", oldBalances: 1 } });
    expect(await gst()).toEqual(before);
    expect(ok(await listSales(owner, {})).total).toBe(0);

    // Payable side: staff see nothing of it; a wrong one is changed, then cancelled.
    const [owe] = ok(await saveOpeningDues(owner, { requestId: randomUUID(), direction: "PAID", rows: [{ ...row, contactId: supplier.id, amount: "250" }] })).rows;
    expect(ok(await listOpeningDues(staff, {})).rows.map((r) => r.id)).toEqual([due.id]);
    expect(code(await listOpeningDues(staff, { direction: "PAID" }))).toBe("FORBIDDEN");
    expect(await agrees(supplier.id, "payable")).toBeCloseTo(250, 2);
    expect(ok(await listPurchases(owner, { due: "overdue" })).oldBalances).toBe(1);
    const changed = ok(await updateOpeningDue(owner, { ...row, id: owe.id, version: owe.version, amount: "200" }));
    expect(changed).toMatchObject({ amount: "200", version: 2 });
    expect(ok(await cancelOpeningDue(owner, { id: owe.id, version: 2, reason: "qa wrong" }))).toMatchObject({ status: "CANCELLED", due: "0" });
    expect(await agrees(supplier.id, "payable")).toBeCloseTo(0, 2);

    // The database holds the hand-written rules too.
    await expect(prisma.paymentAllocation.create({ data: { companyId, paymentId: paid.id, amount: "1", createdById: owner.userId } })).rejects.toThrow();
    await expect(
      prisma.openingDue.create({ data: { companyId, contactId: customer.id, direction: "RECEIVED", billNo: "QA-0", billDate: new Date("2026-03-01"), amount: "0", requestKey: "qa-zero", createdById: owner.userId } })
    ).rejects.toThrow();
  });
});
