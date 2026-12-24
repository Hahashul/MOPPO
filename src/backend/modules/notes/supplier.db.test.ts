import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { contactBalance, recordPayment } from "@/backend/modules/payments/service";
import { cancelPurchase, getPurchase, receivePurchase, savePurchaseDraft } from "@/backend/modules/purchases/service";
import { gstSummary, statement } from "@/backend/modules/reports/service";
import { checkBalances, getItemLedger, postAdjustment } from "@/backend/modules/stock/service";
import {
  cancelSupplierReturn,
  createSupplierReturn,
  getSupplierReturn,
  getSupplierReturnForm,
  listSupplierReturns,
  setSupplierCreditNote,
} from "./supplier";
import type { CreateSupplierReturnInput } from "./schema";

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
  const company = await prisma.company.create({ data: { name: `QA returns ${tag}`, gstRegistration: "REGULAR", stateCode: "27", taxId: "27AAAAA0000A1Z5" } });
  companyId = company.id;
  const member = async (role: "OWNER" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${role}`, email: `${tag}-ret-${role}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId, role } });
    return { companyId, userId: user.id, source: "USER" };
  };
  owner = await member("OWNER");
  staff = await member("STAFF");
  await prisma.warehouse.create({ data: { companyId, name: "Main Store", isDefault: true } });
  kindId = (await prisma.itemKind.create({ data: { companyId, name: "Material", tracksStock: true, canBuy: true } })).id;
  unitId = (await prisma.unit.create({ data: { companyId, name: "Piece", wholeNumbers: true } })).id;
});

/** A received bill for `qty` pieces at `rate` + 18%, of which `got` came. */
async function bill({ qty = "100", rate = "250", got, date = "2026-12-01" }: { qty?: string; rate?: string; got?: string; date?: string } = {}) {
  const item = await prisma.item.create({
    data: { companyId, kindId, unitId, unit: "Piece", sku: `QA-R-${++n}`, name: `QA part ${n}`, hsn: "9405", taxRate: "18", costPrice: "0" },
  });
  const supplier = await prisma.contact.create({ data: { companyId, type: "SUPPLIER", name: `QA supplier ${tag} ${n}`, taxId: "27AAAAA0000A1Z5" } });
  const draft = ok(
    await savePurchaseDraft(owner, { supplierId: supplier.id, billNo: `QR-${tag}-${n}`, billDate: date, lines: [{ itemId: item.id, quantity: qty, rate }], requestId: randomUUID() })
  ).purchase!;
  const received = got === undefined ? [] : [{ lineNo: 1, quantity: got }];
  const result = ok(await receivePurchase(owner, { id: draft.id, version: draft.version, received }));
  return { item, supplier, draft, result, id: result.purchase.id };
}

const view = async (id: string) => ok(await getPurchase(owner, id));
const onHand = async (itemId: string) => (await prisma.stockBalance.findFirst({ where: { itemId } }))?.quantity.toString() ?? "0";
const body = async (purchaseId: string, lines: CreateSupplierReturnInput["lines"], over: Partial<CreateSupplierReturnInput> = {}): Promise<CreateSupplierReturnInput> => ({
  purchaseId, purchaseVersion: (await view(purchaseId)).version, date: "2026-12-25", reason: "qa reason", requestId: randomUUID(), lines, ...over,
});
const owed = async (contactId: string) => {
  const balance = ok(await contactBalance(owner, { contactId })).payable!;
  const net = Number(balance.due) - Number(balance.onAccount);
  const s = ok(await statement(owner, { contactId, from: "2026-04-01", to: "2026-12-31" }));
  expect(Math.abs(Number(s.totals.closing))).toBeCloseTo(Math.abs(net), 2);
  expect(await checkBalances(companyId)).toEqual([]);
  return net;
};
const gst = async (month: string) => {
  const r = ok(await gstSummary(owner, { from: `${month}-01`, to: month === "2026-12" ? "2026-12-25" : `${month}-31` }));
  return Number(r.totals.inTaxable);
};

describe("short delivery", () => {
  it("100 billed, 96 came: 96 go into stock, a Short return takes the rest off the bill, and it can be cancelled", async () => {
    const b = await bill();
    const draft = await bill({ got: "100" }); // all came: no return
    expect(draft.result.shortReturn).toBeNull();

    expect(b.result.purchase.totals.total).toBe("29500");
    const c = await bill({ got: "96" });
    expect(c.result.shortReturn).toMatchObject({ total: "1180", youWillOwe: "28320" });
    expect(c.result.shortReturn!.number).toMatch(/^SR\/2026-27\/\d{4}$/);
    expect(await onHand(c.item.id)).toBe("96");
    const v = await view(c.id);
    expect(v).toMatchObject({ totals: { total: "29500" }, due: "28320", credited: "1180", can: { cancel: true, return: true } });
    expect(v.lines[0]).toMatchObject({ quantity: "100", received: "96", returned: "0" });
    expect(await owed(c.supplier.id)).toBeCloseTo(28320, 2);
    // Receiving again answers with the same return.
    const again = ok(await receivePurchase(owner, { id: c.id, version: c.draft.version, received: [{ lineNo: 1, quantity: "96" }] }));
    expect(again).toMatchObject({ replayed: true, shortReturn: { number: c.result.shortReturn!.number } });

    const form = ok(await getSupplierReturnForm(owner, { purchaseId: c.id }));
    expect(form.lines[0]).toMatchObject({ leftOnBill: "96", onHand: "96", goods: true });

    expect(await cancelPurchase(owner, { id: c.id, version: v.version, reason: "qa wrong" })).toMatchObject({ ok: false, error: { code: "HAS_RETURNS" } });
    const id = c.result.shortReturn!.id!;
    const note = ok(await getSupplierReturn(owner, { id }));
    expect(note).toMatchObject({ short: true, waiting: true, gstMonth: null, usedOnBill: "1180", stock: [] });
    const cancelled = ok(await cancelSupplierReturn(owner, { id, version: note.version, reason: "qa they came" }));
    expect(cancelled).toMatchObject({ note: { status: "CANCELLED" }, stock: [] });
    expect((await view(c.id)).due).toBe("29500");
    expect(await onHand(c.item.id)).toBe("96");
    expect(await owed(c.supplier.id)).toBeCloseTo(29500, 2);
  });

  it("a dry run says what will happen and writes nothing; more than billed is refused", async () => {
    const b = await bill({ qty: "10", got: "0" });
    expect(await onHand(b.item.id)).toBe("0");
    expect(await view(b.id)).toMatchObject({ due: "0", credited: "2950" });
    const item = await prisma.item.findFirst({ where: { id: b.item.id } });
    expect(item!.costPrice.toString()).toBe("0"); // nothing came: the cost price stays

    const draft = ok(
      await savePurchaseDraft(owner, { supplierId: b.supplier.id, billNo: `QD-${tag}`, billDate: "2026-12-01", lines: [{ itemId: b.item.id, quantity: "10", rate: "100" }], requestId: randomUUID() })
    ).purchase!;
    const at = { id: draft.id, version: draft.version };
    const dry = ok(await receivePurchase(owner, { ...at, dryRun: true, received: [{ lineNo: 1, quantity: "6" }] }));
    expect(dry.shortReturn).toEqual({ id: null, number: null, total: "472", youWillOwe: "708" });
    expect((await view(draft.id)).status).toBe("DRAFT");
    expect(code(await receivePurchase(owner, { ...at, received: [{ lineNo: 1, quantity: "11" }] }))).toBe("INVALID_INPUT");
    expect(code(await receivePurchase(owner, { ...at, received: [{ lineNo: 1, quantity: "1.5" }] }))).toBe("INVALID_INPUT");
  });
});

describe("supplier returns", () => {
  it("after full payment: stock goes out at the bill's cost, the money becomes supplier credit, and cancel puts it back", async () => {
    const b = await bill({ qty: "10", rate: "100" }); // 1180
    ok(await recordPayment(owner, { requestId: randomUUID(), direction: "PAID", contactId: b.supplier.id, amount: "1180", mode: "CASH", paidOn: "2026-12-20", allocations: [{ documentId: b.id, amount: "1180" }] }));

    const lines = [{ lineNo: 1, quantity: "3" }];
    const dry = ok(await createSupplierReturn(owner, await body(b.id, lines, { dryRun: true, reason: "", requestId: undefined })));
    expect(dry).toMatchObject({ note: null, preview: { totals: { total: "354" }, dueBefore: "0", dueAfter: "0", supplierCredit: "354", outOfStock: [{ quantity: "3" }] } });
    expect(await onHand(b.item.id)).toBe("10");

    const input = await body(b.id, lines);
    const note = ok(await createSupplierReturn(owner, input)).note!;
    expect(note).toMatchObject({ short: false, unused: "354", usedOnBill: "0", totals: { subtotal: "300", total: "354" }, lines: [{ condition: "GOOD", unitCost: "100" }] });
    expect(await onHand(b.item.id)).toBe("7");
    expect(ok(await createSupplierReturn(owner, input))).toMatchObject({ replayed: true, note: { id: note.id } });
    expect(code(await createSupplierReturn(owner, { ...input, reason: "qa other" }))).toBe("KEY_REUSED");
    const v = await view(b.id);
    expect(v.lines[0]).toMatchObject({ returned: "3" });
    expect(v.stock.map((s) => [s.kind, s.lineNo])).toEqual([["RECEIVED", 1], ["RETURNED", 1]]);
    expect(ok(await getItemLedger(owner, { itemId: b.item.id })).lines[0]).toMatchObject({ noteNumber: note.number, quantity: "-3" });
    expect(await owed(b.supplier.id)).toBeCloseTo(-354, 2);

    expect(code(await createSupplierReturn(staff, input))).toBe("FORBIDDEN");
    expect(code(await getSupplierReturn(staff, { id: note.id }))).toBe("FORBIDDEN");
    expect(await createSupplierReturn(owner, await body(b.id, [{ lineNo: 1, quantity: "8" }]))).toMatchObject({ ok: false, error: { code: "OVER_LEFT", field: "lines.0.quantity" } });

    ok(await cancelSupplierReturn(owner, { id: note.id, version: note.version, reason: "qa wrong" }));
    expect(await onHand(b.item.id)).toBe("10");
    expect(await owed(b.supplier.id)).toBeCloseTo(0, 2);
  });

  it("refuses more than on hand; No goods lowers value only and the last one takes the round off", async () => {
    const b = await bill({ qty: "3", rate: "33.35" }); // 100.05 + 18% = 118.06, round off -0.06
    const total = (await view(b.id)).totals.total;
    ok(await postAdjustment(owner, { itemId: b.item.id, direction: "OUT", quantity: "2", note: "qa used", requestId: randomUUID() }));
    expect(await createSupplierReturn(owner, await body(b.id, [{ lineNo: 1, quantity: "2" }]))).toMatchObject({
      ok: false, error: { code: "INSUFFICIENT_STOCK", message: "Only 1 on hand.", field: "lines.0.quantity" },
    });

    const price = ok(await createSupplierReturn(owner, await body(b.id, [{ lineNo: 1, amount: "10" }]))).note!;
    expect(price.lines[0]).toMatchObject({ condition: "NO_GOODS", quantity: "0", taxableAmount: "10" });
    expect(await onHand(b.item.id)).toBe("1");
    const rest = ok(await createSupplierReturn(owner, await body(b.id, [{ lineNo: 1, amount: "90.05" }]))).note!;
    expect(Number(price.totals.total) + Number(rest.totals.total)).toBeCloseTo(Number(total), 2);
    expect((await view(b.id)).due).toBe("0");
  });

  it("GST counts in the month of the supplier's credit note, or the first open one (D11)", async () => {
    const [octBefore, decBefore] = [await gst("2026-10"), await gst("2026-12")];
    const b = await bill({ qty: "10", rate: "100", date: "2026-10-01" });
    const note = ok(await createSupplierReturn(owner, await body(b.id, [{ lineNo: 1, quantity: "2" }]))).note!;
    expect(await gst("2026-10")).toBeCloseTo(octBefore + 1000, 2);
    expect(await gst("2026-12")).toBeCloseTo(decBefore, 2); // still waiting: not counted
    expect(ok(await listSupplierReturns(owner, { waiting: true, supplierId: b.supplier.id })).total).toBe(1);

    const set = ok(await setSupplierCreditNote(owner, { id: note.id, version: note.version, supplierNoteNo: "QA-CN-1", supplierNoteDate: "2026-10-15" }));
    expect(set).toMatchObject({ waiting: false, gstMonth: "2026-12", supplierNoteNo: "QA-CN-1" });
    expect(await gst("2026-12")).toBeCloseTo(decBefore - 200, 2);
    expect(ok(await listSupplierReturns(owner, { waiting: true, supplierId: b.supplier.id })).total).toBe(0);
  });
});
