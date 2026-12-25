import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { discardSaleDraft } from "@/backend/modules/sales/service";
import { getQuotation, listQuotations, makeInvoiceFromQuotation, saveQuotation, setQuotationStatus } from "./service";

// Batch 12: quotations. Runs against the Neon test branch only.

const tag = `qa${Date.now()}`;
vi.setSystemTime(new Date("2026-12-25T06:00:00Z"));

function ok<T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
}

let companyId: string;
let owner: Ctx;
let itemId: string;
let contactId: string;

beforeAll(async () => {
  const company = await prisma.company.create({ data: { name: `QA quotes ${tag}`, gstRegistration: "REGULAR", stateCode: "27", taxId: "27AAAAA0000A1Z5" } });
  companyId = company.id;
  const user = await prisma.user.create({ data: { name: "QA owner", email: `${tag}-qt@moppo.test`, passwordHash: "x" } });
  await prisma.membership.create({ data: { userId: user.id, companyId, role: "OWNER" } });
  owner = { companyId, userId: user.id, source: "USER" };
  const kindId = (await prisma.itemKind.create({ data: { companyId, name: "Goods", tracksStock: true, canBuy: true, canSell: true } })).id;
  const unitId = (await prisma.unit.create({ data: { companyId, name: "Piece", wholeNumbers: true } })).id;
  itemId = (await prisma.item.create({ data: { companyId, kindId, unitId, unit: "Piece", sku: "QA-Q-1", name: "QA lamp", hsn: "9405", taxRate: "18", salePrice: "100", costPrice: "50" } })).id;
  contactId = (await prisma.contact.create({ data: { companyId, type: "CUSTOMER", name: `QA buyer ${tag}`, taxId: "27AAAAA0000A1Z5" } })).id;
});

const quote = (extra: Record<string, unknown> = {}) => ({ contactId, quoteDate: "2026-12-01", validUntil: "2026-12-10", lines: [{ itemId, quantity: "2", unitPrice: "90" }], requestId: randomUUID(), ...extra });

describe("quotations", () => {
  it("numbers, prices, replays a retry, and shows expired from the date", async () => {
    const input = quote();
    const q = ok(await saveQuotation(owner, input)).quotation!;
    expect(q.number).toMatch(/^QT\/2026-27\/\d{4}$/);
    expect(q.totals.total).toBe("212.4");
    expect(q.expired).toBe(true);
    expect(ok(await saveQuotation(owner, input)).replayed).toBe(true);
    expect(ok(await listQuotations(owner, { status: "expired" })).rows.map((r) => r.id)).toContain(q.id);
  });

  it("two presses on Make invoice give one draft with the quoted price; no stock or money moves", async () => {
    const q = ok(await saveQuotation(owner, quote({ validUntil: "" }))).quotation!;
    await prisma.item.update({ where: { id: itemId }, data: { salePrice: "500" } });
    const press = () => makeInvoiceFromQuotation(owner, { id: q.id, version: q.version });
    const [a, b] = (await Promise.all([press(), press()])).map(ok);
    expect(a.saleId).toBe(b.saleId);
    expect([a.replayed, b.replayed].filter(Boolean)).toHaveLength(1);
    const sales = await prisma.sale.findMany({ where: { companyId, quotationId: q.id }, include: { lines: true } });
    expect(sales).toHaveLength(1);
    expect(sales[0].status).toBe("DRAFT");
    expect(sales[0].total.toString()).toBe("212.4");
    expect(sales[0].lines[0].unitPrice.toString()).toBe("90");
    expect(await prisma.stockMovement.count({ where: { companyId } })).toBe(0);
    expect(await prisma.payment.count({ where: { companyId } })).toBe(0);

    const made = ok(await getQuotation(owner, q.id));
    expect([made.status, made.can.edit, made.invoice?.id]).toEqual(["ACCEPTED", false, a.saleId]);
    expect((await setQuotationStatus(owner, { id: q.id, version: made.version, status: "LOST" })).ok).toBe(false);

    // Discarding the draft frees the quotation.
    ok(await discardSaleDraft(owner, { id: a.saleId, version: sales[0].version }));
    const again = ok(await makeInvoiceFromQuotation(owner, { id: q.id, version: made.version }));
    expect(again.replayed).toBe(false);
    expect(again.saleId).not.toBe(a.saleId);
  });
});
