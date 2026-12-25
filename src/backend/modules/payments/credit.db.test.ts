import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { cancelNote, createNote, getNote } from "@/backend/modules/notes/service";
import { saveOpeningDues } from "@/backend/modules/opening/service";
import { savePurchaseDraft, receivePurchase } from "@/backend/modules/purchases/service";
import { statement } from "@/backend/modules/reports/service";
import { amendInvoice, cancelInvoice, getSale, issueInvoice, previewIssue, saveSaleDraft } from "@/backend/modules/sales/service";
import {
  cancelPayment, contactBalance, getPayment, listCredits, recordPayment, recordRefund, recordSetOff, removeAllocation, removeCredit, applyCredit,
} from "./service";

// Batch 8: use credit, refunds, set-off and the credit limit. Runs against the Neon test branch only.

const tag = `qa${Date.now()}`;
const today = "2026-12-25";
vi.setSystemTime(new Date("2026-12-25T06:00:00Z"));

function ok<T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
}
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "OK" : r.error?.code);

let companyId: string;
let owner: Ctx;
let staff: Ctx;
let itemId: string;
let n = 0;

beforeAll(async () => {
  const company = await prisma.company.create({ data: { name: `QA credit ${tag}`, gstRegistration: "REGULAR", stateCode: "27", taxId: "27AAAAA0000A1Z5", addressLine: "1 QA Road", city: "Pune", pincode: "411001" } });
  companyId = company.id;
  const member = async (role: "OWNER" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${role}`, email: `${tag}-cr-${role}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId, role } });
    return { companyId, userId: user.id, source: "USER" };
  };
  owner = await member("OWNER");
  staff = await member("STAFF");
  await prisma.warehouse.create({ data: { companyId, name: "Main Store", isDefault: true } });
  const kindId = (await prisma.itemKind.create({ data: { companyId, name: "Service", tracksStock: false, canBuy: true, canSell: true } })).id;
  const unitId = (await prisma.unit.create({ data: { companyId, name: "Piece", wholeNumbers: true } })).id;
  // No stock kept, no GST: the totals are the prices.
  itemId = (await prisma.item.create({ data: { companyId, kindId, unitId, unit: "Piece", sku: "QA-C-1", name: "QA fitting", hsn: "9405", taxRate: "0", salePrice: "100", costPrice: "0" } })).id;
});

const contact = (type: "CUSTOMER" | "BOTH" = "CUSTOMER", creditLimit = "0") =>
  prisma.contact.create({ data: { companyId, type, creditLimit, name: `QA contact ${tag} ${++n}`, taxId: "27AAAAA0000A1Z5" } });
const draftFor = async (contactId: string, total: number) =>
  ok(await saveSaleDraft(owner, { contactId, invoiceDate: "2026-12-01", lines: [{ itemId, quantity: String(total / 100) }], requestId: randomUUID(), note: "" })).sale!;
const issue = (ctx: Ctx, d: { id: string; version: number }, extra: { overLimit?: boolean; payment?: { amount: string } } = {}) => issueInvoice(ctx, { id: d.id, version: d.version, ...extra });
const invoice = async (contactId: string, total: number) => ok(await issue(owner, await draftFor(contactId, total))).sale;
const bill = async (supplierId: string, total: number) => {
  const draft = ok(await savePurchaseDraft(owner, { supplierId, billNo: `QC-${tag}-${++n}`, billDate: "2026-12-01", lines: [{ itemId, quantity: "1", rate: String(total) }], requestId: randomUUID() })).purchase!;
  return ok(await receivePurchase(owner, { id: draft.id, version: draft.version })).purchase;
};
const pay = (contactId: string, amount: string, documentId?: string, direction: "RECEIVED" | "PAID" = "RECEIVED") =>
  recordPayment(owner, { requestId: randomUUID(), direction, contactId, amount, mode: "CASH", paidOn: today, allocations: documentId ? [{ documentId, amount }] : [] });
const creditNote = async (saleId: string, amount: string) => {
  const sale = ok(await getSale(owner, saleId));
  return ok(await createNote(owner, { saleId, saleVersion: sale.version, kind: "SALE_CREDIT", date: today, reason: "qa returned", requestId: randomUUID(), lines: [{ lineNo: 1, amount }] })).note!;
};

/** Statement closing = open dues less unused credit, per side. */
async function net(contactId: string, side: "RECEIVABLE" | "PAYABLE" = "RECEIVABLE") {
  const balance = ok(await contactBalance(owner, { contactId }));
  const b = (side === "RECEIVABLE" ? balance.receivable : balance.payable)!;
  const s = ok(await statement(owner, { contactId, side, from: "2026-04-01", to: "2026-12-31" }));
  expect(Number(s.totals.closing)).toBeCloseTo(Number(b.net), 2);
  return Number(b.net);
}

describe("credit limit", () => {
  it("passes when exactly met; 1 paisa over stops staff and warns an owner", async () => {
    const c = await contact("CUSTOMER", "500");
    ok(await issue(staff, await draftFor(c.id, 500)));
    await prisma.contact.update({ where: { id: c.id }, data: { creditLimit: "699.99" } });
    const d = await draftFor(c.id, 200);
    expect(ok(await previewIssue(owner, { id: d.id })).creditLimit).toEqual({ limit: "699.99", over: "0.01" });
    expect(await issue(staff, d)).toMatchObject({ ok: false, error: { code: "CREDIT_LIMIT", details: { over: "0.01", canOverride: "no" } } });
    expect(await issue(staff, d, { overLimit: true })).toMatchObject({ ok: false, error: { code: "CREDIT_LIMIT" } });
    expect(await issue(owner, d)).toMatchObject({ ok: false, error: { code: "CREDIT_LIMIT", details: { canOverride: "yes" } } });
    ok(await issue(owner, d, { overLimit: true }));
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: d.id, action: "ISSUE" } });
    expect(audit.newValue).toMatchObject({ creditLimitOverride: { over: "0.01" } });
  });

  it("does not count what is paid now, or unused credit", async () => {
    const c = await contact("CUSTOMER", "100");
    ok(await issue(staff, await draftFor(c.id, 500), { payment: { amount: "400" } }));
    ok(await pay(c.id, "300"));
    ok(await issue(staff, await draftFor(c.id, 300)));
  });

  it("checks only the increase on an edit", async () => {
    const c = await contact("CUSTOMER", "300");
    const s = await invoice(c.id, 200);
    const edit = (quantity: string, version: number) => amendInvoice(staff, { id: s.id, version, reason: "qa edit", contactId: c.id, lines: [{ itemId, quantity }] });
    const up = ok(await edit("3", s.version)).sale;
    expect(await edit("4", up.version)).toMatchObject({ ok: false, error: { code: "CREDIT_LIMIT", details: { over: "100" } } });
  });

  it("lets only one of two sales at once through", async () => {
    const c = await contact("CUSTOMER", "500");
    const [a, b] = [await draftFor(c.id, 400), await draftFor(c.id, 400)];
    const results = await Promise.all([issue(staff, a), issue(staff, b)]);
    expect(results.map(code).sort()).toEqual(["CREDIT_LIMIT", "OK"]);
  });
});

describe("credit: use and refund", () => {
  it("puts note credit on another invoice once, and takes it off again", async () => {
    const c = await contact();
    const first = await invoice(c.id, 500);
    ok(await pay(c.id, "500", first.id));
    const note = await creditNote(first.id, "300"); // 300 back on a paid invoice
    const second = await invoice(c.id, 200);
    expect(ok(await listCredits(owner, { contactId: c.id, side: "RECEIVED" }))).toMatchObject([{ noteId: note.id, unused: "300" }]);
    expect(ok(await applyCredit(staff, { noteId: note.id, allocations: [{ documentId: second.id, amount: "200" }] }))).toMatchObject({ unused: "100" });
    expect(await net(c.id)).toBe(-100);
    expect(ok(await getSale(owner, second.id))).toMatchObject({ due: "0", can: { cancel: false, amend: false } });
    expect(await cancelInvoice(owner, { id: second.id, version: second.version, reason: "qa no" })).toMatchObject({ ok: false, error: { code: "HAS_PAYMENTS" } });
    const full = ok(await getNote(owner, { id: note.id }));
    expect(await cancelNote(owner, { id: note.id, version: full.version, reason: "qa no" })).toMatchObject({ ok: false, error: { code: "CREDIT_USED" } });
    const [on] = full.usedElsewhere;
    expect(code(await removeCredit(staff, { noteId: note.id, allocationId: on.allocationId, reason: "qa wrong" }))).toBe("FORBIDDEN");
    ok(await removeCredit(owner, { noteId: note.id, allocationId: on.allocationId, reason: "qa wrong" }));
    expect(ok(await getSale(owner, second.id)).due).toBe("200");
    expect(await net(c.id)).toBe(-100);
  });

  it("refunds a note's credit and an advance, never more than is unused", async () => {
    const c = await contact();
    const first = await invoice(c.id, 500);
    ok(await pay(c.id, "500", first.id));
    const note = await creditNote(first.id, "300");
    const advance = ok(await pay(c.id, "250")).payment!;
    const refund = (source: { noteId: string } | { paymentId: string }, amount: string, requestId = randomUUID()) =>
      recordRefund(owner, { ...source, requestId, amount, mode: "CASH", paidOn: today });
    expect(code(await recordRefund(staff, { noteId: note.id, requestId: randomUUID(), amount: "1", mode: "CASH", paidOn: today }))).toBe("FORBIDDEN");
    const requestId = randomUUID();
    const two = await Promise.all([refund({ noteId: note.id }, "300"), refund({ noteId: note.id }, "300")]);
    expect(two.map(code).sort()).toEqual(["CREDIT_SHORT", "OK"]);
    const back = ok(await refund({ paymentId: advance.id }, "100", requestId)).payment!;
    expect(ok(await refund({ paymentId: advance.id }, "100", requestId)).replayed).toBe(true);
    expect(back).toMatchObject({ direction: "PAID", isRefund: true, onAccount: "0", refundOf: { paymentId: advance.id }, can: { allocate: false } });
    expect(await refund({ paymentId: advance.id }, "150.01")).toMatchObject({ ok: false, error: { code: "CREDIT_SHORT", details: { unused: "150" } } });
    expect(await net(c.id)).toBe(-150);
    const source = ok(await getPayment(owner, { id: advance.id }));
    expect(source.allocations).toMatchObject([{ documentType: "REFUND", documentId: back.id }]);
    expect(await cancelPayment(owner, { id: advance.id, version: source.version, reason: "qa no" })).toMatchObject({ ok: false, error: { code: "REFUNDED" } });
    expect(code(await removeAllocation(owner, { id: advance.id, version: source.version, allocationId: source.allocations[0].id, reason: "qa no" }))).toBe("REFUND_LINE");
    const full = ok(await getNote(owner, { id: note.id }));
    expect(full).toMatchObject({ refunded: "300", unused: "0" });
    expect(await cancelNote(owner, { id: note.id, version: full.version, reason: "qa no" })).toMatchObject({ ok: false, error: { code: "CREDIT_USED" } });
    ok(await cancelPayment(owner, { id: back.id, version: back.version, reason: "qa wrong" }));
    expect(await net(c.id)).toBe(-250);
  });
});

describe("set-off", () => {
  it("clears equal amounts on both sides and cancels as a pair", async () => {
    const c = await contact("BOTH");
    const sale = await invoice(c.id, 300);
    const bought = await bill(c.id, 500);
    ok(await saveOpeningDues(owner, { rows: [{ contactId: c.id, billNo: `OB-${tag}`, billDate: "2026-04-01", amount: "50" }], direction: "RECEIVED", requestId: randomUUID() }));
    const old = await prisma.openingDue.findFirstOrThrow({ where: { contactId: c.id } });
    const input = (amount: string, receivables: { documentId: string; amount: string }[]) => ({
      requestId: randomUUID(), contactId: c.id, amount, paidOn: today, receivables, payables: [{ documentId: bought.id, amount }],
    });
    // Larger than the smaller side: the invoices can't take it.
    expect(await recordSetOff(owner, input("400", [{ documentId: sale.id, amount: "400" }]))).toMatchObject({ ok: false, error: { code: "OVER_DUE", field: "receivables.0.amount" } });
    expect(code(await recordSetOff(owner, { ...input("300", [{ documentId: sale.id, amount: "200" }]) }))).toBe("INVALID_INPUT");
    const good = input("350", [{ documentId: sale.id, amount: "300" }, { documentId: old.id, amount: "50" }]);
    expect(code(await recordSetOff(staff, good))).toBe("FORBIDDEN");
    const made = ok(await recordSetOff(owner, good));
    expect(made.receipt).toMatchObject({ mode: "SET_OFF", onAccount: "0", setOffWith: { paymentId: made.payment!.id }, can: { removeAllocation: false } });
    expect(ok(await recordSetOff(owner, good)).replayed).toBe(true);
    expect(await net(c.id)).toBe(0);
    expect(await net(c.id, "PAYABLE")).toBe(150);
    const half = made.payment!;
    expect(code(await removeAllocation(owner, { id: half.id, version: half.version, allocationId: half.allocations[0].id, reason: "qa no" }))).toBe("SET_OFF_LINE");
    ok(await cancelPayment(owner, { id: half.id, version: half.version, reason: "qa wrong" }));
    expect(ok(await getPayment(owner, { id: made.receipt!.id })).status).toBe("CANCELLED");
    expect(await net(c.id)).toBe(350);
    expect(await net(c.id, "PAYABLE")).toBe(500);
  });

  it("is only for a contact that is both", async () => {
    const c = await contact();
    const sale = await invoice(c.id, 100);
    const r = await recordSetOff(owner, { requestId: randomUUID(), contactId: c.id, amount: "100", paidOn: today, receivables: [{ documentId: sale.id, amount: "100" }], payables: [{ documentId: "none", amount: "100" }] });
    expect(code(r)).toBe("NOT_BOTH");
  });
});

describe("the database", () => {
  it("refuses a slice with two targets", async () => {
    const c = await contact();
    const sale = await invoice(c.id, 100);
    const p = ok(await pay(c.id, "100")).payment!;
    await expect(
      prisma.paymentAllocation.create({ data: { companyId, paymentId: p.id, saleId: sale.id, refundId: p.id, amount: "1", createdById: owner.userId } })
    ).rejects.toThrow(/PaymentAllocation_one_target/);
  });
});
