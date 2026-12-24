import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { wipeCompany } from "@/backend/modules/company/wipe";
import { contactBalance, recordPayment, removeAllocation } from "@/backend/modules/payments/service";
import { receivablesAgeing, statement } from "@/backend/modules/reports/service";
import { amendInvoice, cancelInvoice, getSale, issueInvoice, listSales, saveSaleDraft } from "@/backend/modules/sales/service";
import { checkBalances, getItemLedger, postAdjustment } from "@/backend/modules/stock/service";
import { cancelNote, createNote, getNote, getReturnForm, listNotes } from "./service";
import type { CreateNoteInput } from "./schema";

// Runs against the Neon test branch only. Each run makes its own QA companies.

const tag = `qa${Date.now()}`;
const NOW = new Date("2026-12-25T06:00:00Z");
vi.setSystemTime(NOW); // the fixtures are dated December 2026

async function makeCompany(label: string) {
  const company = await prisma.company.create({
    data: { name: `QA ${label} ${tag}`, gstRegistration: "REGULAR", stateCode: "27", taxId: "27AAAAA0000A1Z5" },
  });
  const member = async (who: string, role: "OWNER" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${who}`, email: `${tag}-${label}-${who}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role } });
    return { companyId: company.id, userId: user.id, source: "USER" };
  };
  await prisma.warehouse.create({ data: { companyId: company.id, name: "Main Store", isDefault: true } });
  const kind = await prisma.itemKind.create({ data: { companyId: company.id, name: "Product", tracksStock: true, canSell: true } });
  const unit = await prisma.unit.create({ data: { companyId: company.id, name: "Piece", wholeNumbers: true } });
  const owner = await member("owner", "OWNER");
  let n = 0;
  /** A stocked item, a customer and an issued invoice of `qty` of it. */
  const issued = async (qty = "2", price = "100", taxRate = "18", state = "27") => {
    const item = await prisma.item.create({
      data: {
        companyId: company.id, kindId: kind.id, unitId: unit.id, unit: "Piece", sku: `QA-${label}-${++n}`, name: `QA ${label} item ${n}`,
        hsn: "9405", taxRate, salePrice: price, costPrice: "40",
      },
    });
    const customer = await prisma.contact.create({
      data: { companyId: company.id, type: "CUSTOMER", name: `QA customer ${tag} ${n}`, taxId: `${state}AAAAA0000A1Z5` },
    });
    ok(await postAdjustment(owner, { itemId: item.id, direction: "IN", quantity: "10", note: "qa start", requestId: randomUUID() }));
    const draft = ok(await saveSaleDraft(owner, { contactId: customer.id, invoiceDate: "2026-12-01", lines: [{ itemId: item.id, quantity: qty }], requestId: randomUUID(), note: "" }));
    const sale = ok(await issueInvoice(owner, { id: draft.sale!.id, version: draft.sale!.version })).sale;
    return { item, customer, sale };
  };
  return { company, owner, staff: await member("staff", "STAFF"), issued };
}

function ok<T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
}
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "OK" : r.error?.code);

let A: Awaited<ReturnType<typeof makeCompany>>;
let B: Awaited<ReturnType<typeof makeCompany>>;
beforeAll(async () => {
  [A, B] = [await makeCompany("a"), await makeCompany("b")];
});

const noteInput = (sale: { id: string; version: number }, lines: CreateNoteInput["lines"], over: Partial<CreateNoteInput> = {}): CreateNoteInput => ({
  saleId: sale.id, saleVersion: sale.version, kind: "SALE_CREDIT", date: "2026-12-25", reason: "qa reason", requestId: randomUUID(), lines, ...over,
});
const make = async (sale: { id: string; version: number }, lines: CreateNoteInput["lines"], over: Partial<CreateNoteInput> = {}) =>
  ok(await createNote(A.owner, noteInput(sale, lines, over))).note!;
const saleNow = async (id: string) => ok(await getSale(A.owner, id));
const onHand = async (itemId: string) => (await prisma.stockBalance.findFirst({ where: { itemId } }))?.quantity.toString();
const pay = async (contactId: string, saleId: string, amount: string) =>
  ok(await recordPayment(A.owner, { requestId: randomUUID(), direction: "RECEIVED", contactId, amount, mode: "CASH", paidOn: "2026-12-20", allocations: [{ documentId: saleId, amount }] }));

/** Statement closing = open dues - unused credit = ageing net. */
async function agrees(contactId: string) {
  const balance = ok(await contactBalance(A.owner, { contactId })).receivable;
  const net = Number(balance.due) - Number(balance.onAccount);
  const s = ok(await statement(A.owner, { contactId, from: "2026-04-01", to: "2026-12-31" }));
  expect(Number(s.totals.closing)).toBeCloseTo(net, 2);
  const ageing = ok(await receivablesAgeing(A.owner, { contactId }));
  expect(ageing.rows.reduce((t, r) => t + Number(r.net), 0)).toBeCloseTo(net, 2);
  expect(await checkBalances(A.company.id)).toEqual([]);
}

describe("credit notes", () => {
  it("part return: good goes back to stock, damaged doesn't; the invoice owes less and is locked", async () => {
    const { item, customer, sale } = await A.issued("5");
    const lines = [{ lineNo: 1, good: "2", damaged: "1" }];
    const dry = ok(await createNote(A.owner, noteInput(sale, lines, { dryRun: true, reason: "", requestId: undefined })));
    expect(dry).toMatchObject({
      note: null,
      preview: { totals: { subtotal: "300", cgst: "27", sgst: "27", total: "354" }, dueBefore: "590", dueAfter: "236", customerCredit: "0", backToStock: [{ quantity: "2" }] },
    });
    expect(await onHand(item.id)).toBe("5");

    const body = noteInput(sale, lines);
    const note = ok(await createNote(A.owner, body)).note!;
    expect(note).toMatchObject({ number: "CN/2026-27/0001", status: "ACTIVE", usedOnInvoice: "354", unused: "0", totals: { total: "354" } });
    expect(note.lines.map((l) => [l.condition, l.quantity, l.unitCost])).toEqual([["GOOD", "2", "40"], ["DAMAGED", "1", null]]);
    expect(await onHand(item.id)).toBe("7");
    expect(ok(await createNote(A.owner, body))).toMatchObject({ replayed: true, note: { id: note.id } });
    expect(code(await createNote(A.owner, { ...body, reason: "qa other" }))).toBe("KEY_REUSED");

    const view = await saleNow(sale.id);
    expect(view).toMatchObject({ due: "236", credited: "354", paid: "0", can: { amend: false, cancel: false, correct: true } });
    expect(view.lines[0].returned).toBe("3");
    expect(view.notes).toMatchObject([{ number: note.number, cancelled: false }]);
    expect(view.stock.map((s) => s.kind)).toEqual(["SOLD", "RETURNED"]);
    expect(view.history).toEqual(expect.arrayContaining([expect.objectContaining({ event: "CREDIT_NOTE", detail: note.number })]));
    const ledger = ok(await getItemLedger(A.owner, { itemId: item.id }));
    expect(ledger.lines[0]).toMatchObject({ noteNumber: note.number, quantity: "2", entry: "ADDED" });
    expect(code(await cancelInvoice(A.owner, { id: sale.id, version: view.version, reason: "qa wrong" }))).toBe("HAS_NOTES");
    expect(
      code(await amendInvoice(A.owner, { id: sale.id, version: view.version, reason: "qa wrong", contactId: customer.id, note: "", lines: [{ itemId: item.id, quantity: "4" }] }))
    ).toBe("HAS_NOTES");
    expect(ok(await listSales(A.owner, { contactId: customer.id })).rows[0]).toMatchObject({ payment: "unpaid", due: "236", can: { amend: false, cancel: false } });
    await agrees(customer.id);

    expect(code(await createNote(A.staff, noteInput(sale, lines)))).toBe("FORBIDDEN");
    expect(code(await getReturnForm(A.staff, { saleId: sale.id }))).toBe("FORBIDDEN");
    expect(ok(await getNote(A.staff, { id: note.id })).lines[0].unitCost).toBeNull();
    expect(code(await getNote(B.owner, { id: note.id }))).toBe("NOT_FOUND");
    expect(code(await createNote(B.owner, noteInput(sale, lines)))).toBe("SALE_NOT_FOUND");
    expect(ok(await listNotes(B.owner, {})).total).toBe(0);
  });

  it("returning piece by piece adds up to the invoice to the paisa, then nothing is left", async () => {
    const { customer, sale } = await A.issued("3", "33.33", "5");
    for (let i = 0; i < 3; i++) await make(sale, [{ lineNo: 1, good: "1" }]);
    const view = await saleNow(sale.id);
    expect(view).toMatchObject({ due: "0", credited: view.totals.total });
    expect(ok(await listSales(A.owner, { contactId: customer.id, payment: "credited" })).rows[0]).toMatchObject({ payment: "credited" });
    expect(ok(await getReturnForm(A.owner, { saleId: sale.id }))).toMatchObject({ nothingToCredit: true, lines: [{ leftQuantity: "0", leftAmount: "0", leftTotal: "0" }] });
    expect(code(await createNote(A.owner, noteInput(sale, [{ lineNo: 1, good: "1" }])))).toBe("OVER_LEFT");
    await agrees(customer.id);
  });

  it("two returns racing for the last piece: one is saved", async () => {
    const { sale } = await A.issued("1");
    const two = await Promise.all([0, 1].map(() => createNote(A.owner, noteInput(sale, [{ lineNo: 1, good: "1" }]))));
    expect(two.map(code).sort()).toEqual(["OK", "OVER_LEFT"]);
    await agrees((await saleNow(sale.id)).buyer.contactId);
  });

  it("on a part-paid invoice the excess is customer credit; cancel gives the due back", async () => {
    const { item, customer, sale } = await A.issued("2");
    await pay(customer.id, sale.id, "200");
    const note = await make(sale, [{ lineNo: 1, good: "1" }]);
    expect(note).toMatchObject({ usedOnInvoice: "36", unused: "82" });
    expect(await saleNow(sale.id)).toMatchObject({ due: "0", paid: "200", credited: "36" });
    expect(ok(await contactBalance(A.owner, { contactId: customer.id })).receivable).toMatchObject({ due: "0", onAccount: "82", unusedCredit: "82" });
    expect(ok(await listNotes(A.owner, { contactId: customer.id })).rows).toMatchObject([{ creditLeft: "82" }]);
    await agrees(customer.id);

    expect(ok(await cancelNote(A.owner, { id: note.id, version: note.version, reason: "", dryRun: true })).stock).toMatchObject([{ quantity: "-1", onHandAfter: "8" }]);
    expect(await onHand(item.id)).toBe("9");
    expect(code(await cancelNote(A.staff, { id: note.id, version: note.version, reason: "qa undo" }))).toBe("FORBIDDEN");
    const done = ok(await cancelNote(A.owner, { id: note.id, version: note.version, reason: "qa undo" }));
    expect(done.note).toMatchObject({ status: "CANCELLED", cancelReason: "qa undo", unused: "0", can: { cancel: false } });
    expect(await onHand(item.id)).toBe("8");
    expect(await saleNow(sale.id)).toMatchObject({ due: "36", credited: "0" });
    await agrees(customer.id);
  });

  it("a payment taken off later makes the invoice owe again", async () => {
    const { customer, sale } = await A.issued("2");
    const paid = await pay(customer.id, sale.id, "236");
    await make(sale, [{ lineNo: 1, damaged: "1" }]);
    const p = paid.payment!;
    ok(await removeAllocation(A.owner, { id: p.id, allocationId: p.allocations[0].id, version: p.version, reason: "qa wrong" }));
    expect(await saleNow(sale.id)).toMatchObject({ due: "236", paid: "0", credited: "0" });
    await agrees(customer.id);
  });

  it("price only: an amount lowers the value, moves no stock and can't pass what is left", async () => {
    const { item, sale } = await A.issued("2", "100", "18", "24"); // other state: IGST
    const note = await make(sale, [{ lineNo: 1, amount: "50" }]);
    expect(note.totals).toEqual({ subtotal: "50", cgst: "0", sgst: "0", igst: "9", total: "59" });
    expect(note.stock).toEqual([]);
    expect(await onHand(item.id)).toBe("8");
    expect(code(await createNote(A.owner, noteInput(sale, [{ lineNo: 1, amount: "150.01" }])))).toBe("OVER_LEFT");
    expect(code(await createNote(A.owner, noteInput(sale, [{ lineNo: 1, amount: "1", good: "1" }])))).toBe("INVALID_INPUT");
    expect(code(await createNote(A.owner, noteInput(sale, [{ lineNo: 1, good: "0.5" }])))).toBe("WHOLE_NUMBER_REQUIRED");
    expect(code(await createNote(A.owner, noteInput(sale, [{ lineNo: 1 }])))).toBe("NOTHING_TO_SAVE");
    expect(code(await createNote(A.owner, noteInput({ ...sale, version: sale.version + 1 }, [{ lineNo: 1, amount: "1" }])))).toBe("STALE");
    // The return of both pieces takes what value is left.
    expect((await make(sale, [{ lineNo: 1, good: "2" }])).totals).toMatchObject({ subtotal: "150", igst: "27" });
  });

  it("a return can't be cancelled once the goods are sold again", async () => {
    const { item, sale } = await A.issued("2");
    const note = await make(sale, [{ lineNo: 1, good: "2" }]);
    ok(await postAdjustment(A.owner, { itemId: item.id, direction: "OUT", quantity: "9", note: "qa out", requestId: randomUUID() }));
    expect(code(await cancelNote(A.owner, { id: note.id, version: note.version, reason: "qa undo" }))).toBe("SOLD_AGAIN");
    expect(await onHand(item.id)).toBe("1");
  });
});

describe("debit notes and dates", () => {
  it("adds to what is due; cancel is refused if the invoice would be overpaid", async () => {
    const { customer, sale } = await A.issued("2");
    const note = await make(sale, [{ lineNo: 1, amount: "100" }], { kind: "SALE_DEBIT" });
    expect(note).toMatchObject({ number: "DN/2026-27/0001", totals: { total: "118" }, usedOnInvoice: "0", unused: "0" });
    expect(await saleNow(sale.id)).toMatchObject({ due: "354", debitNotes: "118" });
    await agrees(customer.id);
    await pay(customer.id, sale.id, "354");
    expect(ok(await listSales(A.owner, { contactId: customer.id })).rows[0]).toMatchObject({ payment: "paid", due: "0" });
    expect(code(await cancelNote(A.owner, { id: note.id, version: note.version, reason: "qa undo" }))).toBe("WOULD_OVERPAY");
    expect(code(await createNote(A.owner, noteInput(sale, [{ lineNo: 1, good: "1" }], { kind: "SALE_DEBIT" })))).toBe("INVALID_INPUT");
    await agrees(customer.id);
  });

  it("refuses a date before the invoice, a closed month and a credit after 30 November", async () => {
    const { sale } = await A.issued("2");
    expect(code(await createNote(A.owner, noteInput(sale, [{ lineNo: 1, amount: "1" }], { date: "2026-11-30" })))).toBe("DATE_BEFORE_INVOICE");
    expect(code(await createNote(A.owner, noteInput(sale, [{ lineNo: 1, amount: "1" }], { date: "2026-12-26" })))).toBe("DATE_IN_FUTURE");
    expect(code(await createNote(A.owner, noteInput(sale, [{ lineNo: 1, amount: "1" }], { reason: "" })))).toBe("REASON_REQUIRED");
    const note = await make(sale, [{ lineNo: 1, amount: "1" }]);
    try {
      vi.setSystemTime(new Date("2027-12-05T06:00:00Z"));
      expect(code(await cancelNote(A.owner, { id: note.id, version: note.version, reason: "qa undo" }))).toBe("MONTH_CLOSED");
      expect(code(await createNote(A.owner, noteInput(sale, [{ lineNo: 1, amount: "1" }])))).toBe("MONTH_CLOSED");
      expect(code(await createNote(A.owner, noteInput(sale, [{ lineNo: 1, amount: "1" }], { date: "2027-12-05" })))).toBe("TOO_LATE");
      expect(ok(await getReturnForm(A.owner, { saleId: sale.id })).creditClosed).toContain("30 Nov 2027");
      expect((await make(sale, [{ lineNo: 1, amount: "1" }], { kind: "SALE_DEBIT", date: "2027-12-05" })).number).toBe("DN/2027-28/0001");
    } finally {
      vi.setSystemTime(NOW);
    }
  });
});

describe("the database", () => {
  it("refuses rows that don't fit", async () => {
    const { customer, sale } = await A.issued("1");
    const co = A.company.id;
    const payment = (await pay(customer.id, sale.id, "1")).payment!;
    const note = await make(sale, [{ lineNo: 1, amount: "1" }]);
    const alloc = (over: object) => prisma.paymentAllocation.create({ data: { companyId: co, amount: "1", createdById: A.owner.userId, ...over } });
    await expect(alloc({ saleId: sale.id })).rejects.toThrow(/PaymentAllocation_one_source/);
    await expect(alloc({ saleId: sale.id, paymentId: payment.id, noteId: note.id })).rejects.toThrow(/PaymentAllocation_one_source/);
    await expect(alloc({ paymentId: payment.id })).rejects.toThrow(/PaymentAllocation_one_target/);
    const row = { companyId: co, number: "X/1", date: NOW, contactId: customer.id, partyName: "qa", supplyType: "INTRA" as const, subtotal: "1", total: "1", reason: "qa", createdById: A.owner.userId };
    await expect(prisma.note.create({ data: { ...row, kind: "SALE_CREDIT", requestKey: "qa1" } })).rejects.toThrow(/Note_document_fits_kind/);
    await expect(prisma.note.create({ data: { ...row, kind: "SALE_CREDIT", saleId: sale.id, total: "-1", requestKey: "qa2" } })).rejects.toThrow(/Note_total_not_negative/);
    await expect(prisma.note.create({ data: { ...row, kind: "SALE_CREDIT", saleId: sale.id, status: "CANCELLED", requestKey: "qa3" } })).rejects.toThrow(/Note_cancelled_has_time/);
    const line = await prisma.noteLine.findFirstOrThrow({ where: { noteId: note.id } });
    await expect(prisma.noteLine.update({ where: { id: line.id }, data: { quantity: "-1" } })).rejects.toThrow(/NoteLine_not_negative/);
  });

  it("a company with notes can still be erased", async () => {
    const c = await makeCompany("w");
    const { sale } = await c.issued("2");
    ok(await createNote(c.owner, noteInput(sale, [{ lineNo: 1, good: "1" }])));
    await prisma.company.update({ where: { id: c.company.id }, data: { deletedAt: new Date(Date.now() - 40 * 24 * 3600 * 1000), deletedById: c.owner.userId } });
    vi.useRealTimers(); // the erase trigger reads the database clock
    expect(await wipeCompany(c.company.id)).toBe(true);
    vi.setSystemTime(NOW);
  });
});
