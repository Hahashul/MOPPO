import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { deleteContact } from "@/backend/modules/contacts/service";
import { receivePurchase, savePurchaseDraft, cancelPurchase, getPurchase } from "@/backend/modules/purchases/service";
import { amendInvoice, cancelInvoice, previewAmend, getSale, getWalkInCustomer, issueInvoice, saveSaleDraft } from "@/backend/modules/sales/service";
import { checkBalances } from "@/backend/modules/stock/service";
import { todayIst, type PaymentView, type RecordInput } from "./schema";
import { allocatePayment, cancelPayment, contactBalance, getPayment, listOpenDocuments, listPayments, recordPayment, removeAllocation } from "./service";

// Runs against the Neon test branch only (test/db-setup.ts). Payments and documents
// can't be deleted, so each run makes its own QA companies and leaves them there.

const tag = `qa${Date.now()}`;
const GSTIN = "27AAAAA0000A1Z5"; // made-up, valid format

async function makeCompany(label: string) {
  const company = await prisma.company.create({ data: { name: `QA ${label} ${tag}`, gstRegistration: "REGULAR", stateCode: "27", taxId: GSTIN } });
  const member = async (who: string, role: "OWNER" | "ADMIN" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${who}`, email: `${tag}-${label}-${who}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role } });
    return { companyId: company.id, userId: user.id, source: "USER" };
  };
  await prisma.warehouse.create({ data: { companyId: company.id, name: "Main Store", isDefault: true } });
  const service = await prisma.itemKind.create({ data: { companyId: company.id, name: "Service", tracksStock: false, canSell: true, canBuy: true } });
  const unit = await prisma.unit.create({ data: { companyId: company.id, name: "Piece", wholeNumbers: true } });
  const item = await prisma.item.create({
    data: { companyId: company.id, kindId: service.id, unitId: unit.id, unit: "Piece", sku: `QA-${label}`, name: `QA ${label} service`, hsn: "9983", taxRate: "0", salePrice: "100" },
  });
  let n = 0;
  const contact = (type: "CUSTOMER" | "SUPPLIER" | "BOTH") =>
    prisma.contact.create({ data: { companyId: company.id, type, name: `QA ${type} ${tag} ${++n}`, taxId: GSTIN } });
  return { company, item, contact, owner: await member("owner", "OWNER"), admin: await member("admin", "ADMIN"), staff: await member("staff", "STAFF") };
}
type Co = Awaited<ReturnType<typeof makeCompany>>;

let A: Co;
let B: Co;
beforeAll(async () => {
  [A, B] = [await makeCompany("a"), await makeCompany("b")];
});

afterEach(async () => {
  for (const co of [A, B]) expect(await checkBalances(co.company.id)).toEqual([]);
});

const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "OK" : r.error?.code);
const ok = <T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T => {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
};

/** An issued invoice of `qty` x 100 (no GST) to a fresh customer, or to `contactId`. */
async function invoice(co: Co, qty = 10, contactId?: string) {
  const cid = contactId ?? (await co.contact("CUSTOMER")).id;
  const d = ok(await saveSaleDraft(co.owner, { contactId: cid, invoiceDate: "2026-12-01", lines: [{ itemId: co.item.id, quantity: String(qty) }], requestId: randomUUID(), note: "" }));
  const s = ok(await issueInvoice(co.owner, { id: d.sale!.id, version: d.sale!.version })).sale;
  return { contactId: cid, sale: s };
}
let billNo = 0;
/** A received bill of `qty` x 100 (no GST) from a fresh supplier, or from `supplierId`. */
async function bill(co: Co, qty = 10, supplierId?: string) {
  const sid = supplierId ?? (await co.contact("SUPPLIER")).id;
  const d = ok(
    await savePurchaseDraft(co.owner, {
      supplierId: sid, billNo: `QB-${tag}-${++billNo}`, billDate: "2026-12-01",
      lines: [{ itemId: co.item.id, quantity: String(qty), rate: "100" }], requestId: randomUUID(),
    })
  );
  const p = ok(await receivePurchase(co.owner, { id: d.purchase!.id, version: d.purchase!.version })).purchase;
  return { supplierId: sid, purchase: p };
}

const rec = (over: Partial<RecordInput> & { contactId: string }): RecordInput => ({
  requestId: randomUUID(), direction: "RECEIVED", amount: "100", mode: "UPI", paidOn: "2026-12-10", allocations: [], ...over,
});
async function receive(ctx: Ctx, contactId: string, amount: string, allocations: { documentId: string; amount: string }[] = [], over: Partial<RecordInput> = {}) {
  return ok(await recordPayment(ctx, rec({ contactId, amount, allocations, ...over }))).payment as PaymentView;
}
const saleOf = async (ctx: Ctx, id: string) => ok(await getSale(ctx, id));
const sequence = async (co: Co, docType: string) =>
  (await prisma.numberSequence.findFirst({ where: { companyId: co.company.id, docType: docType as never } }))?.next ?? 0;
const audits = (co: Co, entityId: string, action: string) => prisma.auditLog.count({ where: { companyId: co.company.id, entity: "Payment", entityId, action } });

// The fixtures are dated December 2026: pin "today" so their GST month stays open.
vi.setSystemTime(new Date("2026-12-25T06:00:00Z"));

describe("recording a receipt", () => {
  it("a part payment leaves the invoice issued with the rest due; the number is RCT and gap-free", async () => {
    const { contactId, sale } = await invoice(A, 10); // 1000
    const p = await receive(A.owner, contactId, "400", [{ documentId: sale.id, amount: "400" }], { reference: "UTR1", note: "qa" });
    expect(p).toMatchObject({ direction: "RECEIVED", status: "ACTIVE", amount: "400", allocated: "400", onAccount: "0", mode: "UPI", reference: "UTR1", paidOn: "2026-12-10", version: 1, source: "USER" });
    expect(p.number).toMatch(/^RCT\/2026-27\/\d{4}$/);
    const after = await saleOf(A.owner, sale.id);
    expect(after).toMatchObject({ status: "ISSUED", paid: "400", due: "600" });
    expect(after.payments).toHaveLength(1);
    expect(await audits(A, p.id, "RECORD")).toBe(1);
  });

  it("settles an invoice in full across two payments and the due reaches 0", async () => {
    const { contactId, sale } = await invoice(A, 3);
    await receive(A.owner, contactId, "100", [{ documentId: sale.id, amount: "100" }]);
    await receive(A.owner, contactId, "200", [{ documentId: sale.id, amount: "200" }]);
    expect(await saleOf(A.owner, sale.id)).toMatchObject({ paid: "300", due: "0" });
    expect(ok(await listOpenDocuments(A.owner, { direction: "RECEIVED", contactId })).documents).toEqual([]);
  });

  it("an overpayment stays on account and can be allocated later", async () => {
    const { contactId, sale } = await invoice(A, 2); // 200
    const p = await receive(A.owner, contactId, "500", [{ documentId: sale.id, amount: "200" }]);
    expect(p).toMatchObject({ allocated: "200", onAccount: "300" });
    const bal = ok(await contactBalance(A.owner, { contactId }));
    expect(bal.receivable).toMatchObject({ due: "0", onAccount: "300", net: "-300" });
    const next = (await invoice(A, 1, contactId)).sale;
    const r = ok(await allocatePayment(A.staff, { id: p.id, version: p.version, allocations: [{ documentId: next.id, amount: "100" }] }));
    expect(r.payment).toMatchObject({ allocated: "300", onAccount: "200", version: 2 });
    expect(await audits(A, p.id, "ALLOCATE")).toBe(1);
  });

  it("a payment with no allocations is all on account", async () => {
    const cu = await A.contact("CUSTOMER");
    expect(await receive(A.owner, cu.id, "75.50")).toMatchObject({ allocated: "0", onAccount: "75.5" });
  });

  it("refuses bad input and writes nothing, taking no number", async () => {
    const { contactId, sale } = await invoice(A, 1); // 100
    const before = await sequence(A, "RECEIPT");
    const n = await prisma.payment.count({ where: { companyId: A.company.id } });
    const doc = (amount: string) => [{ documentId: sale.id, amount }];
    expect(code(await recordPayment(A.owner, rec({ contactId, amount: "0" })))).toBe("AMOUNT_INVALID");
    expect(code(await recordPayment(A.owner, rec({ contactId, amount: "-5" })))).toBe("AMOUNT_INVALID");
    expect(code(await recordPayment(A.owner, rec({ contactId, amount: "1.234" })))).toBe("AMOUNT_INVALID");
    expect(code(await recordPayment(A.owner, rec({ contactId, mode: "BARTER" })))).toBe("MODE_INVALID");
    expect(code(await recordPayment(A.owner, rec({ contactId, paidOn: "2099-01-01" })))).toBe("DATE_IN_FUTURE");
    expect(code(await recordPayment(A.owner, rec({ contactId, amount: "500", allocations: doc("101") })))).toBe("OVER_DUE");
    expect(code(await recordPayment(A.owner, rec({ contactId, amount: "50", allocations: doc("60") })))).toBe("ALLOCATION_EXCEEDS_PAYMENT");
    expect(code(await recordPayment(A.owner, rec({ contactId, amount: "100", allocations: [...doc("20"), ...doc("30")] })))).toBe("DUPLICATE_LINE");
    expect(code(await recordPayment(A.owner, rec({ contactId, amount: "50", allocations: [{ documentId: "nope", amount: "5" }] })))).toBe("DOCUMENT_NOT_FOUND");
    expect(code(await recordPayment(A.owner, rec({ contactId: "nope" })))).toBe("CONTACT_NOT_FOUND");
    expect(code(await recordPayment(A.owner, { ...rec({ contactId }), requestId: "x" }))).toBe("INVALID_INPUT");
    expect(await sequence(A, "RECEIPT")).toBe(before);
    expect(await prisma.payment.count({ where: { companyId: A.company.id } })).toBe(n);
  });

  it("refuses a document of another contact, the wrong side, and one that is not open", async () => {
    const { contactId, sale } = await invoice(A, 1);
    const other = await A.contact("CUSTOMER");
    expect(code(await recordPayment(A.owner, rec({ contactId: other.id, amount: "10", allocations: [{ documentId: sale.id, amount: "10" }] })))).toBe("WRONG_CONTACT");
    const sup = await A.contact("SUPPLIER");
    expect(code(await recordPayment(A.owner, rec({ contactId: sup.id })))).toBe("WRONG_DIRECTION");
    const cus = await A.contact("CUSTOMER");
    expect(code(await recordPayment(A.owner, rec({ contactId: cus.id, direction: "PAID" })))).toBe("WRONG_DIRECTION");
    const d = ok(await saveSaleDraft(A.owner, { contactId, invoiceDate: "2026-12-01", lines: [{ itemId: A.item.id, quantity: "1" }], requestId: randomUUID(), note: "" }));
    expect(code(await recordPayment(A.owner, rec({ contactId, amount: "10", allocations: [{ documentId: d.sale!.id, amount: "10" }] })))).toBe("NOT_OPEN");
    // A bill id can't be used on a receipt.
    const { purchase } = await bill(A, 1);
    expect(code(await recordPayment(A.owner, rec({ contactId, amount: "10", allocations: [{ documentId: purchase.id, amount: "10" }] })))).toBe("DOCUMENT_NOT_FOUND");
  });

  it("a BOTH contact can take a receipt and make a payment, each with its own balance side", async () => {
    const both = await A.contact("BOTH");
    const { sale } = await invoice(A, 1, both.id);
    const { purchase } = await bill(A, 2, both.id);
    await receive(A.owner, both.id, "30", [{ documentId: sale.id, amount: "30" }]);
    const out = ok(await recordPayment(A.owner, rec({ contactId: both.id, direction: "PAID", amount: "50", allocations: [{ documentId: purchase.id, amount: "50" }] }))).payment!;
    expect(out.number).toMatch(/^PMT\/2026-27\/\d{4}$/);
    const bal = ok(await contactBalance(A.owner, { contactId: both.id }));
    expect(bal.receivable).toMatchObject({ due: "70", openCount: 1 });
    expect(bal.payable).toMatchObject({ due: "150", openCount: 1 });
    expect(await getPurchase(A.owner, purchase.id)).toMatchObject({ ok: true, data: { paid: "50", due: "150" } });
  });

  it("a retry with the same requestId returns the saved payment and takes no second number", async () => {
    const cu = await A.contact("CUSTOMER");
    const input = rec({ contactId: cu.id, amount: "10" });
    const one = ok(await recordPayment(A.owner, input));
    const seq = await sequence(A, "RECEIPT");
    const two = ok(await recordPayment(A.owner, input));
    expect(two).toMatchObject({ replayed: true, payment: { id: one.payment!.id, number: one.payment!.number } });
    expect(one.replayed).toBe(false);
    expect(await sequence(A, "RECEIPT")).toBe(seq);
  });

  it("a dry run writes nothing and shows the due before and after", async () => {
    const { contactId, sale } = await invoice(A, 2);
    const seq = await sequence(A, "RECEIPT");
    const r = ok(await recordPayment(A.owner, rec({ contactId, amount: "150", allocations: [{ documentId: sale.id, amount: "150" }], dryRun: true })));
    expect(r.payment).toBeNull();
    expect(r.preview).toMatchObject({ allocated: "150", onAccount: "0", changes: [{ documentId: sale.id, dueBefore: "200", dueAfter: "50" }] });
    expect(await sequence(A, "RECEIPT")).toBe(seq);
    expect(await saleOf(A.owner, sale.id)).toMatchObject({ paid: "0" });
  });

  it("two people settling the last due at once: one wins, the other gets OVER_DUE, and numbers have no gaps", async () => {
    const { contactId, sale } = await invoice(A, 1); // 100
    const go = () => recordPayment(A.owner, rec({ contactId, amount: "100", allocations: [{ documentId: sale.id, amount: "100" }] }));
    const rs = await Promise.all([go(), go()]);
    expect(rs.map(code).sort()).toEqual(["OK", "OVER_DUE"]);
    expect(await saleOf(A.owner, sale.id)).toMatchObject({ paid: "100", due: "0" });
    const nums = (await prisma.payment.findMany({ where: { companyId: A.company.id, direction: "RECEIVED" }, select: { number: true } })).map((x) => Number(x.number.split("/")[2])).sort((a, b) => a - b);
    expect(nums).toEqual(nums.map((_, i) => i + 1));
  });
});

describe("taking an allocation off", () => {
  it("restores the due, keeps the row, and puts the money back on account", async () => {
    const { contactId, sale } = await invoice(A, 2);
    const p = await receive(A.owner, contactId, "200", [{ documentId: sale.id, amount: "200" }]);
    const alloc = p.allocations[0];
    expect(code(await removeAllocation(A.owner, { id: p.id, allocationId: alloc.id, version: 99, reason: "qa wrong" }))).toBe("STALE");
    // Staff may not lift the paid-invoice lock: refused, preview too, and no button.
    for (const dryRun of [false, true]) {
      expect(await removeAllocation(A.staff, { id: p.id, allocationId: alloc.id, version: p.version, reason: "qa staff try", dryRun })).toMatchObject({
        ok: false, error: { code: "FORBIDDEN", message: "Only an owner or admin can take a payment off an invoice or bill." },
      });
    }
    expect(ok(await getPayment(A.staff, { id: p.id })).can.removeAllocation).toBe(false);
    expect(ok(await getPayment(A.admin, { id: p.id })).can.removeAllocation).toBe(true);
    expect(await saleOf(A.owner, sale.id)).toMatchObject({ paid: "200" });
    const r = ok(await removeAllocation(A.admin, { id: p.id, allocationId: alloc.id, version: p.version, reason: "qa wrong invoice" })).payment!;
    expect(r).toMatchObject({ allocated: "0", onAccount: "200", version: 2 });
    expect(r.allocations).toHaveLength(1);
    expect(r.allocations[0].removedAt).not.toBeNull();
    expect(await saleOf(A.owner, sale.id)).toMatchObject({ paid: "0", due: "200" });
    expect(await prisma.paymentAllocation.count({ where: { paymentId: p.id } })).toBe(1);
    expect(code(await removeAllocation(A.owner, { id: p.id, allocationId: alloc.id, version: r.version, reason: "qa again" }))).toBe("ALLOCATION_NOT_FOUND");
    expect(await audits(A, p.id, "UNALLOCATE")).toBe(1);
  });
});

describe("cancelling a payment", () => {
  it("needs an owner or admin and a reason, frees the invoice, and keeps the number", async () => {
    const { contactId, sale } = await invoice(A, 2);
    const p = await receive(A.owner, contactId, "200", [{ documentId: sale.id, amount: "200" }]);
    expect(code(await cancelPayment(A.staff, { id: p.id, version: p.version, reason: "qa wrong" }))).toBe("FORBIDDEN");
    expect(code(await cancelPayment(A.admin, { id: p.id, version: p.version, reason: "" }))).toBe("REASON_REQUIRED");
    expect(code(await cancelPayment(A.admin, { id: p.id, version: 9, reason: "qa wrong" }))).toBe("STALE");
    const r = ok(await cancelPayment(A.admin, { id: p.id, version: p.version, reason: "qa wrong amount" })).payment!;
    expect(r).toMatchObject({ status: "CANCELLED", number: p.number, allocated: "0", onAccount: "0", cancelReason: "qa wrong amount" });
    expect(r.can).toMatchObject({ allocate: false, cancel: false });
    expect(await saleOf(A.owner, sale.id)).toMatchObject({ paid: "0", due: "200" });
    expect(code(await cancelPayment(A.owner, { id: p.id, version: r.version, reason: "qa again" }))).toBe("ALREADY_CANCELLED");
    expect(code(await allocatePayment(A.owner, { id: p.id, version: r.version, allocations: [{ documentId: sale.id, amount: "10" }] }))).toBe("ALREADY_CANCELLED");
    expect(await audits(A, p.id, "CANCEL")).toBe(1);
    // A cancelled payment leaves the balance.
    expect(ok(await contactBalance(A.owner, { contactId })).receivable).toMatchObject({ due: "200", onAccount: "0" });
  });

  it("a dry run changes nothing", async () => {
    const { contactId } = await invoice(A, 1);
    const p = await receive(A.owner, contactId, "20");
    ok(await cancelPayment(A.owner, { id: p.id, version: p.version, reason: "qa try", dryRun: true }));
    expect(ok(await getPayment(A.owner, { id: p.id }))).toMatchObject({ status: "ACTIVE", version: 1 });
  });
});

describe("invoices and bills with payments", () => {
  it("cancelling an invoice with payments is refused until the payment is taken off", async () => {
    const { contactId, sale } = await invoice(A, 1);
    const p = await receive(A.owner, contactId, "40", [{ documentId: sale.id, amount: "40" }]);
    const r = await cancelInvoice(A.owner, { id: sale.id, version: sale.version, reason: "qa wrong" });
    expect(code(r)).toBe("HAS_PAYMENTS");
    expect(!r.ok && r.error.message).toContain(p.number);
    ok(await cancelPayment(A.owner, { id: p.id, version: p.version, reason: "qa wrong" }));
    expect(code(await cancelInvoice(A.owner, { id: sale.id, version: sale.version, reason: "qa wrong" }))).toBe("OK");
  });

  it("cancelling a bill with payments is refused", async () => {
    const { supplierId, purchase } = await bill(A, 1);
    const p = ok(await recordPayment(A.owner, rec({ contactId: supplierId, direction: "PAID", amount: "40", allocations: [{ documentId: purchase.id, amount: "40" }] }))).payment!;
    expect(code(await cancelPurchase(A.owner, { id: purchase.id, version: purchase.version, reason: "qa wrong" }))).toBe("HAS_PAYMENTS");
    ok(await cancelPayment(A.owner, { id: p.id, version: p.version, reason: "qa wrong" }));
    expect(code(await cancelPurchase(A.owner, { id: purchase.id, version: purchase.version, reason: "qa wrong" }))).toBe("OK");
  });

  it("amending an invoice below what is paid is refused; at or above is fine; changing the customer is refused", async () => {
    const { contactId, sale } = await invoice(A, 10); // 1000
    await receive(A.owner, contactId, "600", [{ documentId: sale.id, amount: "600" }]);
    const amend = (qty: string, over: object = {}, v = sale.version) =>
      amendInvoice(A.owner, { id: sale.id, version: v, reason: "qa fix", contactId, note: "", lines: [{ itemId: A.item.id, quantity: qty }], ...over } as never);
    expect(code(await amend("5"))).toBe("AMEND_BELOW_PAID");
    const other = await A.contact("CUSTOMER");
    expect(code(await amend("10", { contactId: other.id }))).toBe("HAS_PAYMENTS");
    expect(code(await amend("6"))).toBe("OK");
    expect(await saleOf(A.owner, sale.id)).toMatchObject({ paid: "600", due: "0" });
  });

  it("a contact with payments can't be deleted", async () => {
    const cu = await A.contact("CUSTOMER");
    await receive(A.owner, cu.id, "10");
    const r = (await deleteContact(A.company.id, cu.id, A.owner.userId!)) as { errors?: string[] };
    expect(r.errors?.[0]).toContain("payments");
    expect(await prisma.contact.count({ where: { id: cu.id } })).toBe(1);
  });
});

describe("lists and balances", () => {
  it("open documents are oldest first with paid and due, and match the balance to the paisa", async () => {
    const cu = await A.contact("CUSTOMER");
    const s1 = (await invoice(A, 3, cu.id)).sale; // 300
    const s2 = (await invoice(A, 2, cu.id)).sale; // 200
    await receive(A.owner, cu.id, "120.50", [{ documentId: s1.id, amount: "100.25" }]);
    const open = ok(await listOpenDocuments(A.owner, { direction: "RECEIVED", contactId: cu.id }));
    expect(open.documents.map((d) => [d.documentId, d.paid, d.due])).toEqual([[s1.id, "100.25", "199.75"], [s2.id, "0", "200"]]);
    const bal = ok(await contactBalance(A.owner, { contactId: cu.id })).receivable;
    expect(bal).toMatchObject({ due: "399.75", openCount: 2, onAccount: "20.25", net: "379.5" });
  });

  it("lists payments with filters and keeps company B out", async () => {
    const cu = await A.contact("CUSTOMER");
    const p = await receive(A.owner, cu.id, "11", [], { reference: `ref-${tag}` });
    const rows = ok(await listPayments(A.owner, { q: `ref-${tag}` })).rows;
    expect(rows.map((r) => r.id)).toEqual([p.id]);
    expect(ok(await listPayments(A.owner, { contactId: cu.id, direction: "PAID" })).rows).toEqual([]);
    expect(ok(await listPayments(B.owner, { q: `ref-${tag}` })).rows).toEqual([]);
    expect(code(await getPayment(B.owner, { id: p.id }))).toBe("PAYMENT_NOT_FOUND");
    expect(code(await cancelPayment(B.owner, { id: p.id, version: 1, reason: "qa steal" }))).toBe("PAYMENT_NOT_FOUND");
    expect(code(await recordPayment(B.owner, rec({ contactId: cu.id })))).toBe("CONTACT_NOT_FOUND");
  });
});

describe("issue and take payment", () => {
  const draftFor = async (co: Co, contactId: string, qty = 10) =>
    ok(await saveSaleDraft(co.owner, { contactId, invoiceDate: "2026-12-01", lines: [{ itemId: co.item.id, quantity: String(qty) }], requestId: randomUUID(), note: "" })).sale!;
  const receipts = (co: Co) => prisma.payment.count({ where: { companyId: co.company.id, direction: "RECEIVED" } });

  it("issues the invoice and records the receipt in one go: paid in full at once", async () => {
    const cu = await A.contact("CUSTOMER");
    const d = await draftFor(A, cu.id, 3); // 300
    const r = ok(await issueInvoice(A.staff, { id: d.id, version: d.version, payment: { amount: "300", mode: "CASH" } }));
    expect(r.sale).toMatchObject({ status: "ISSUED", paid: "300", due: "0" });
    expect(r.sale.payments).toHaveLength(1);
    expect(r.sale.payments[0]).toMatchObject({ mode: "CASH", amount: "300" });
    expect(r.sale.payments[0].number).toMatch(/^RCT\/2026-27\/\d{4}$/);
    const pay = await prisma.payment.findFirstOrThrow({ where: { id: r.sale.payments[0].paymentId } });
    expect(pay).toMatchObject({ contactId: cu.id, source: "USER", createdById: A.staff.userId });
    expect(await audits(A, pay.id, "RECORD")).toBe(1);
  });

  it("a part payment leaves the rest due; the invoice stays issued", async () => {
    const cu = await A.contact("CUSTOMER");
    const d = await draftFor(A, cu.id, 3);
    const r = ok(await issueInvoice(A.owner, { id: d.id, version: d.version, payment: { amount: "100.50", mode: "UPI", reference: "UTR9" } }));
    expect(r.sale).toMatchObject({ status: "ISSUED", paid: "100.5", due: "199.5" });
  });

  it("without a payment the invoice is issued on credit as before", async () => {
    const cu = await A.contact("CUSTOMER");
    const d = await draftFor(A, cu.id, 1);
    const r = ok(await issueInvoice(A.owner, { id: d.id, version: d.version }));
    expect(r.sale).toMatchObject({ paid: "0", due: "100", payments: [] });
  });

  it("double submit makes one receipt: both calls succeed and the second is a replay", async () => {
    const cu = await A.contact("CUSTOMER");
    const d = await draftFor(A, cu.id, 2);
    const go = () => issueInvoice(A.owner, { id: d.id, version: d.version, payment: { amount: "200", mode: "CASH" } });
    const rs = await Promise.all([go(), go()]);
    expect(rs.map(code)).toEqual(["OK", "OK"]);
    expect(rs.filter((r) => r.ok && r.data.replayed)).toHaveLength(1);
    expect(await prisma.payment.count({ where: { contactId: cu.id } })).toBe(1);
    expect(await saleOf(A.owner, d.id)).toMatchObject({ paid: "200", due: "0" });
  });

  it("a refused payment leaves everything undone: still a draft, no number taken, no receipt", async () => {
    const cu = await A.contact("CUSTOMER");
    const d = await draftFor(A, cu.id, 1); // 100
    const seqSale = await sequence(A, "SALE");
    const seqRct = await sequence(A, "RECEIPT");
    const n = await receipts(A);
    const issue = (payment: object) => issueInvoice(A.owner, { id: d.id, version: d.version, payment } as never);
    const over = await issue({ amount: "100.01", mode: "CASH" });
    expect(code(over)).toBe("PAYMENT_REFUSED");
    expect(!over.ok && over.error.field).toBe("payment.amount");
    expect(code(await issue({ amount: "0", mode: "CASH" }))).toBe("PAYMENT_REFUSED");
    expect(code(await issue({ amount: "10", mode: "BARTER" }))).toBe("PAYMENT_REFUSED");
    expect(code(await issue({ amount: "10", mode: "CASH", paidOn: "2099-01-01" }))).toBe("PAYMENT_REFUSED");
    expect(await saleOf(A.owner, d.id)).toMatchObject({ status: "DRAFT", number: null });
    expect(await sequence(A, "SALE")).toBe(seqSale);
    expect(await sequence(A, "RECEIPT")).toBe(seqRct);
    expect(await receipts(A)).toBe(n);
  });

  it("a dry run with a payment writes nothing and refuses more than the total", async () => {
    const cu = await A.contact("CUSTOMER");
    const d = await draftFor(A, cu.id, 1);
    expect(code(await issueInvoice(A.owner, { id: d.id, version: d.version, dryRun: true, payment: { amount: "500", mode: "CASH" } }))).toBe("PAYMENT_REFUSED");
    ok(await issueInvoice(A.owner, { id: d.id, version: d.version, dryRun: true, payment: { amount: "100", mode: "CASH" } }));
    expect(await saleOf(A.owner, d.id)).toMatchObject({ status: "DRAFT" });
  });
});

describe("walk-in customer", () => {
  it("is made on first use in the company's state, once, and reused", async () => {
    const a = ok(await getWalkInCustomer(A.staff));
    expect(a).toMatchObject({ name: "Walk-in customer", stateCode: "27", stateName: "Maharashtra" });
    expect(ok(await getWalkInCustomer(A.owner)).id).toBe(a.id);
    const row = await prisma.contact.findFirstOrThrow({ where: { id: a.id } });
    expect(row).toMatchObject({ type: "CUSTOMER", code: "WALK-IN", companyId: A.company.id });
    expect(await prisma.auditLog.count({ where: { companyId: A.company.id, entity: "Contact", entityId: a.id, action: "CREATE" } })).toBe(1);
    expect(ok(await getWalkInCustomer(B.owner)).id).not.toBe(a.id);
  });

  it("parallel first use still makes one contact", async () => {
    const C = await makeCompany("c");
    const rs = await Promise.all([getWalkInCustomer(C.owner), getWalkInCustomer(C.staff), getWalkInCustomer(C.admin)]);
    expect(new Set(rs.map((r) => ok(r).id)).size).toBe(1);
    expect(await prisma.contact.count({ where: { companyId: C.company.id, code: "WALK-IN" } })).toBe(1);
  });

  it("a counter sale to the walk-in customer: issue and take cash in one action", async () => {
    const w = ok(await getWalkInCustomer(A.staff));
    const d = ok(await saveSaleDraft(A.staff, { contactId: w.id, invoiceDate: "2026-12-01", lines: [{ itemId: A.item.id, quantity: "2" }], requestId: randomUUID(), note: "" })).sale!;
    const r = ok(await issueInvoice(A.staff, { id: d.id, version: d.version, payment: { amount: "200", mode: "CASH" } }));
    expect(r.sale).toMatchObject({ status: "ISSUED", paid: "200", due: "0", buyer: { contactId: w.id, stateCode: "27" }, supplyType: "INTRA" });
  });

  it("an archived walk-in customer is refused with a clear message", async () => {
    const C = await makeCompany("d");
    const w = ok(await getWalkInCustomer(C.owner));
    await prisma.contact.update({ where: { id: w.id }, data: { isActive: false } });
    expect(code(await getWalkInCustomer(C.owner))).toBe("WALK_IN_ARCHIVED");
  });
});

describe("limits from the security review", () => {
  it("taking an allocation off needs a reason, which is audited", async () => {
    const { contactId, sale } = await invoice(A, 1);
    const p = await receive(A.owner, contactId, "50", [{ documentId: sale.id, amount: "50" }]);
    const alloc = p.allocations[0].id;
    expect(code(await removeAllocation(A.owner, { id: p.id, allocationId: alloc, version: p.version }))).toBe("REASON_REQUIRED");
    expect(code(await removeAllocation(A.owner, { id: p.id, allocationId: alloc, version: p.version, reason: "no" }))).toBe("REASON_REQUIRED");
    expect(await saleOf(A.owner, sale.id)).toMatchObject({ paid: "50" });
    ok(await removeAllocation(A.owner, { id: p.id, allocationId: alloc, version: p.version, reason: "qa entered on wrong invoice" }));
    const row = await prisma.auditLog.findFirstOrThrow({ where: { entityId: p.id, action: "UNALLOCATE" } });
    expect(JSON.stringify(row.newValue)).toContain("qa entered on wrong invoice");
  });

  it("a payment can't be dated before the invoice it settles", async () => {
    const { contactId, sale } = await invoice(A, 1); // dated 2026-12-01
    const r = await recordPayment(A.owner, rec({ contactId, amount: "10", paidOn: "2026-11-30", allocations: [{ documentId: sale.id, amount: "10" }] }));
    expect(code(r)).toBe("DATE_BEFORE_DOCUMENT");
    ok(await recordPayment(A.owner, rec({ contactId, amount: "10", paidOn: "2026-12-01", allocations: [{ documentId: sale.id, amount: "10" }] })));
    const open = await receive(A.owner, contactId, "5", [], { paidOn: "2026-11-01" }); // on account: no document, no limit
    expect(code(await allocatePayment(A.owner, { id: open.id, version: open.version, allocations: [{ documentId: sale.id, amount: "5" }] }))).toBe("DATE_BEFORE_DOCUMENT");
  });

  it("a payment request id used again with other values is KEY_REUSED; the same values replay", async () => {
    const cu = await A.contact("CUSTOMER");
    const input = rec({ contactId: cu.id, amount: "10" });
    ok(await recordPayment(A.owner, input));
    expect(code(await recordPayment(A.owner, { ...input, amount: "11" }))).toBe("KEY_REUSED");
    expect(code(await recordPayment(A.owner, { ...input, mode: "CASH" }))).toBe("KEY_REUSED");
    expect(ok(await recordPayment(A.owner, input)).replayed).toBe(true);
  });

  it("staff date invoices within this financial year up to today; an owner or admin may use any date", async () => {
    const cu = await A.contact("CUSTOMER");
    const save = (ctx: Ctx, invoiceDate: string) =>
      saveSaleDraft(ctx, { contactId: cu.id, invoiceDate, lines: [{ itemId: A.item.id, quantity: "1" }], requestId: randomUUID(), note: "" });
    const t = todayIst();
    const fy = Number(t.slice(0, 4)) - (t.slice(5, 7) < "04" ? 1 : 0); // the financial year starts 1 April
    expect(code(await save(A.staff, "2020-05-01"))).toBe("DATE_NOT_ALLOWED"); // earlier year
    expect(code(await save(A.staff, `${fy}-03-31`))).toBe("DATE_NOT_ALLOWED"); // last day of the year before
    expect(code(await save(A.staff, "2099-01-01"))).toBe("DATE_NOT_ALLOWED"); // future
    expect(code(await save(A.staff, `${fy}-04-01`))).toBe("OK");
    expect(code(await save(A.admin, "2020-05-01"))).toBe("OK");
    expect(code(await save(A.owner, "2099-01-01"))).toBe("OK");
  });

  it("a draft's request id used again with other lines is KEY_REUSED; the same request replays", async () => {
    const cu = await A.contact("CUSTOMER");
    const input = { contactId: cu.id, invoiceDate: "2026-12-01", lines: [{ itemId: A.item.id, quantity: "1" }], requestId: randomUUID(), note: "" };
    const one = ok(await saveSaleDraft(A.owner, input));
    expect(code(await saveSaleDraft(A.owner, { ...input, lines: [{ itemId: A.item.id, quantity: "2" }] }))).toBe("KEY_REUSED");
    expect(code(await saveSaleDraft(A.owner, { ...input, note: "other" }))).toBe("KEY_REUSED");
    expect(ok(await saveSaleDraft(A.owner, input))).toMatchObject({ replayed: true, sale: { id: one.sale!.id } });
  });
});

describe("who may change prices and GST on invoices", () => {
  const draftOf = (ctx: Ctx, contactId: string, line: object) =>
    saveSaleDraft(ctx, { contactId, invoiceDate: "2026-12-01", lines: [{ itemId: A.item.id, quantity: "2", ...line }], requestId: randomUUID(), note: "" });

  it("only the GST slabs are accepted on a line", async () => {
    const cu = await A.contact("CUSTOMER");
    for (const rate of ["0", "0.25", "3", "5", "12", "18", "28", "5.00"]) expect(code(await draftOf(A.owner, cu.id, { taxRate: rate })), rate).toBe("OK");
    for (const rate of ["13", "7.5", "100", "-5", "abc", "29"]) expect(code(await draftOf(A.owner, cu.id, { taxRate: rate })), rate).toBe("INVALID_INPUT");
  });

  it("a price of 0 needs an owner or admin; staff get a plain sentence", async () => {
    const cu = await A.contact("CUSTOMER");
    const r = await draftOf(A.staff, cu.id, { unitPrice: "0" });
    expect(code(r)).toBe("FORBIDDEN");
    expect(!r.ok && r.error.message).toBe("Only an owner or admin can invoice a line at a price of 0.");
    expect(code(await draftOf(A.admin, cu.id, { unitPrice: "0" }))).toBe("OK");
    expect(code(await draftOf(A.owner, cu.id, { unitPrice: "0" }))).toBe("OK");
    expect(code(await draftOf(A.staff, cu.id, { unitPrice: "100" }))).toBe("OK");
  });

  it("on an issued invoice staff change quantity and note; price, GST rate and customer are for owner or admin", async () => {
    const { contactId, sale } = await invoice(A, 2); // price 100, GST 0
    const other = await A.contact("CUSTOMER");
    const amend = (ctx: Ctx, over: object = {}, line: object = {}, version = sale.version) =>
      amendInvoice(ctx, { id: sale.id, version, reason: "qa fix", contactId, note: "", lines: [{ itemId: A.item.id, quantity: "3", ...line }], ...over } as never);
    expect(code(await amend(A.staff, {}, { unitPrice: "150" }))).toBe("FORBIDDEN");
    expect(code(await amend(A.staff, {}, { taxRate: "18" }))).toBe("FORBIDDEN");
    expect(code(await amend(A.staff, { contactId: other.id }))).toBe("FORBIDDEN");
    expect(code(await amend(A.staff, { dryRun: true }, { unitPrice: "150" }))).toBe("FORBIDDEN");
    const pre = await previewAmend(A.staff, { id: sale.id, version: sale.version, reason: "qa", contactId: other.id, note: "", lines: [{ itemId: A.item.id, quantity: "3" }] });
    expect(code(pre)).toBe("FORBIDDEN");
    expect(await saleOf(A.owner, sale.id)).toMatchObject({ version: sale.version, totals: { total: "200" } });
    // the same price and rate the invoice already has, a new quantity, a note: fine for staff
    expect(code(await amend(A.staff, { note: "qa note" }, { unitPrice: "100", taxRate: "0" }))).toBe("OK");
    const now = await saleOf(A.owner, sale.id);
    expect(now.totals.total).toBe("300");
    // owner and admin may change price, rate and customer
    expect(code(await amend(A.owner, {}, { quantity: "3", unitPrice: "150" }, now.version))).toBe("OK");
    expect(code(await amend(A.admin, { contactId: other.id }, { quantity: "3", unitPrice: "150" }, now.version + 1))).toBe("OK");
  });
});

describe("buyer state is saved back to the contact", () => {
  const stateOf = async (id: string) => ((await prisma.contact.findFirstOrThrow({ where: { id } })).address as { state?: string } | null)?.state;
  const save = (ctx: Ctx, contactId: string, buyerStateCode?: string) =>
    saveSaleDraft(ctx, { contactId, invoiceDate: "2026-12-01", lines: [{ itemId: A.item.id, quantity: "1" }], requestId: randomUUID(), note: "", buyerStateCode });

  it("fills an empty state once, audited, also for staff", async () => {
    const cu = await prisma.contact.create({ data: { companyId: A.company.id, type: "CUSTOMER", name: `QA nostate ${tag}` } });
    expect(code(await save(A.staff, cu.id, "24"))).toBe("OK");
    expect(await stateOf(cu.id)).toBe("Gujarat");
    expect(await prisma.auditLog.count({ where: { companyId: A.company.id, entity: "Contact", entityId: cu.id, action: "UPDATE" } })).toBe(1);
  });

  it("never overwrites a state the contact already has", async () => {
    const cu = await prisma.contact.create({ data: { companyId: A.company.id, type: "CUSTOMER", name: `QA hasstate ${tag}`, address: { line1: "1 Road", city: "X", state: "Maharashtra", pincode: "400001" } } });
    expect(code(await save(A.owner, cu.id, "24"))).toBe("OK");
    expect(await stateOf(cu.id)).toBe("Maharashtra");
    expect(await prisma.auditLog.count({ where: { entityId: cu.id, action: "UPDATE" } })).toBe(0);
  });

  it("changes nothing without a chosen state", async () => {
    const cu = await prisma.contact.create({ data: { companyId: A.company.id, type: "CUSTOMER", name: `QA none ${tag}` } });
    await save(A.owner, cu.id);
    expect(await stateOf(cu.id)).toBeUndefined();
  });
});
