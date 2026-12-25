import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { getSale } from "@/backend/modules/sales/service";
import { cancelChallan, getChallan, makeInvoiceFromChallan, recordChallanReturn, saveChallan, setEwayBill } from "./service";

// Batch 14: delivery challans and e-way bill numbers. Runs against the Neon test branch only.

const tag = `qa${Date.now()}`;
vi.setSystemTime(new Date("2026-12-25T06:00:00Z"));

function ok<T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
}

let companyId: string;
let owner: Ctx;
let goodsId: string;
let rawId: string;
let customerId: string;
let workerId: string;

beforeAll(async () => {
  const company = await prisma.company.create({ data: { name: `QA challans ${tag}`, gstRegistration: "REGULAR", stateCode: "27", taxId: "27AAAAA0000A1Z5" } });
  companyId = company.id;
  const user = await prisma.user.create({ data: { name: "QA owner", email: `${tag}-dc@moppo.test`, passwordHash: "x" } });
  await prisma.membership.create({ data: { userId: user.id, companyId, role: "OWNER" } });
  owner = { companyId, userId: user.id, source: "USER" };
  const unitId = (await prisma.unit.create({ data: { companyId, name: "Piece", wholeNumbers: true } })).id;
  const item = async (name: string, canSell: boolean) => {
    const kindId = (await prisma.itemKind.create({ data: { companyId, name, tracksStock: true, canBuy: true, canSell } })).id;
    return (await prisma.item.create({ data: { companyId, kindId, unitId, unit: "Piece", sku: `QA-${name}`, name: `QA ${name}`, hsn: "9405", taxRate: "18", salePrice: "100", costPrice: "50" } })).id;
  };
  goodsId = await item("lamp", true);
  rawId = await item("sheet", false);
  customerId = (await prisma.contact.create({ data: { companyId, type: "CUSTOMER", name: `QA buyer ${tag}`, taxId: "27AAAAA0000A1Z5" } })).id;
  workerId = (await prisma.contact.create({ data: { companyId, type: "SUPPLIER", name: `QA worker ${tag}`, taxId: "24AAAAA0000A1Z5" } })).id;
});

const challan = (extra: Record<string, unknown>) => ({ challanDate: "2026-12-20", requestId: randomUUID(), ...extra });

describe("delivery challans", () => {
  it("job work: raw material to another state, part returned; stock never moves", async () => {
    const input = challan({ contactId: workerId, purpose: "JOB_WORK", vehicle: "MH 01 AB 1234", lines: [{ itemId: rawId, quantity: "5" }] });
    const c = ok(await saveChallan(owner, input)).challan!;
    expect(c.number).toMatch(/^DC\/2026-27\/\d{4}$/);
    expect([c.totals.total, c.ewayBill.mayBeNeeded, c.can.makeInvoice]).toEqual(["590", true, false]);
    expect(ok(await saveChallan(owner, input)).replayed).toBe(true);

    const back = (returned: string, version: number) => recordChallanReturn(owner, { id: c.id, version, lines: [{ lineNo: 1, returned }] });
    expect((await back("6", c.version)).ok).toBe(false);
    const part = ok(await back("2", c.version)).challan;
    expect([part.status, part.lines[0].returned, part.can.edit, part.can.cancel]).toEqual(["OPEN", "2", false, false]);
    expect(ok(await back("2", c.version)).challan.version).toBe(part.version); // a retry
    expect((await cancelChallan(owner, { id: c.id, version: part.version })).ok).toBe(false);
    expect(ok(await back("5", part.version)).challan.status).toBe("RETURNED");
    expect(await prisma.stockMovement.count({ where: { companyId } })).toBe(0);
  });

  it("invoice later: once, for what did not come back, carrying the e-way number", async () => {
    const c = ok(await saveChallan(owner, challan({ contactId: customerId, purpose: "INVOICE_LATER", lines: [{ itemId: goodsId, quantity: "3" }] }))).challan!;
    ok(await setEwayBill(owner, { doc: "CHALLAN", id: c.id, ewayBillNo: "1234 5678 9012", ewayBillDate: "2026-12-20" }));
    const part = ok(await recordChallanReturn(owner, { id: c.id, version: c.version, lines: [{ lineNo: 1, returned: "1" }] })).challan;
    const press = () => makeInvoiceFromChallan(owner, { id: c.id, version: part.version });
    const [a, b] = (await Promise.all([press(), press()])).map(ok);
    expect(a.saleId).toBe(b.saleId);
    expect(await prisma.sale.count({ where: { companyId, challanId: c.id } })).toBe(1);

    const sale = ok(await getSale(owner, a.saleId));
    expect([sale.status, sale.lines[0].quantity, sale.challan?.number, sale.ewayBill.number]).toEqual(["DRAFT", "2", c.number, "123456789012"]);
    const after = ok(await getChallan(owner, c.id));
    expect([after.status, after.can.recordReturn, after.can.cancel]).toEqual(["INVOICED", false, false]);
    expect(await prisma.stockMovement.count({ where: { companyId } })).toBe(0);

    const set = (ewayBillNo: string) => setEwayBill(owner, { doc: "SALE", id: a.saleId, ewayBillNo, ewayBillDate: "" });
    expect(ok(await set("12345678901234")).number).toBe("12345678901234");
    expect((await set("1234567890123")).ok).toBe(false);
    expect(ok(await set("")).number).toBeNull();
  });
});
