import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { createUnit } from "@/backend/modules/item-setup/service";
import { createNote } from "@/backend/modules/notes/service";
import { cancelInvoice, getSale, issueInvoice, saveSaleDraft } from "@/backend/modules/sales/service";
import { exportReport, gstReturn, gstSummary } from "./service";

// Batch 6: one hand-worked month (November 2026). Runs against the Neon test branch only.

const tag = `qa${Date.now()}`;
vi.setSystemTime(new Date("2026-12-25T06:00:00Z"));

function ok<T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
}

let companyId: string;
let owner: Ctx;
let staff: Ctx;
let regIntra: string, regInter: string, walkIn: string;
let a: string, blank: string, none: string, zero: string;

beforeAll(async () => {
  const company = await prisma.company.create({ data: { name: `QA gst ${tag}`, gstRegistration: "REGULAR", stateCode: "27", taxId: "27AAAAA0000A1Z5", addressLine: "1 QA Road", city: "Pune", pincode: "411001" } });
  companyId = company.id;
  const member = async (role: "OWNER" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${role}`, email: `${tag}-gst-${role}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId, role } });
    return { companyId, userId: user.id, source: "USER" };
  };
  owner = await member("OWNER");
  staff = await member("STAFF");
  await prisma.warehouse.create({ data: { companyId, name: "Main Store", isDefault: true } });
  const kindId = (await prisma.itemKind.create({ data: { companyId, name: "Service", tracksStock: false, canBuy: true, canSell: true } })).id;
  const nos = await createUnit(companyId, { name: "Nos" }, owner.userId); // the code comes from the name
  const odd = await createUnit(companyId, { name: "QAunit" }, owner.userId);
  const item = async (name: string, hsn: string, taxRate: string, salePrice: string, unit = nos) =>
    (await prisma.item.create({ data: { companyId, kindId, unitId: unit.id, unit: unit.name, sku: name, name, hsn, taxRate, salePrice, costPrice: "0" } })).id;
  a = await item("QA-A", "9405", "18", "1000");
  blank = await item("QA-BLANK", "", "18", "100");
  none = await item("QA-NONE", "", "18", "200", odd);
  zero = await item("QA-ZERO", "9405", "0", "100000");
  const contact = async (name: string, taxId: string | null) => (await prisma.contact.create({ data: { companyId, type: "CUSTOMER", name, taxId } })).id;
  regIntra = await contact("QA registered", "27AAAAA0000A1Z5");
  regInter = await contact("QA registered away", "29AAAAA0000A1Z5");
  walkIn = await contact("QA unregistered", null);
});

async function invoice(contactId: string, lines: { itemId: string; quantity: string; unitPrice?: string }[], date = "2026-11-10", buyerStateCode?: string) {
  const draft = ok(await saveSaleDraft(owner, { contactId, invoiceDate: date, lines, buyerStateCode, requestId: randomUUID(), note: "" })).sale!;
  return ok(await issueInvoice(owner, { id: draft.id, version: draft.version })).sale;
}
const credit = async (saleId: string, amount: string) => {
  const sale = ok(await getSale(owner, saleId));
  ok(await createNote(owner, { saleId, saleVersion: sale.version, kind: "SALE_CREDIT", date: "2026-11-20", reason: "qa price", requestId: randomUUID(), lines: [{ lineNo: 1, amount }] }));
};
const setCompany = (data: object) => prisma.company.update({ where: { id: companyId }, data });

describe("GST reports for one month", () => {
  it("adds up the same everywhere", async () => {
    const one = (itemId: string, quantity = "1") => [{ itemId, quantity }];
    const at = (day: string) => vi.setSystemTime(new Date(`${day}T06:00:00Z`)); // a month closes on the 10th of the next
    at("2026-11-09");
    const b2b = await invoice(regIntra, one(a, "2"), "2026-11-09");
    const lastMonth = await invoice(walkIn, one(a), "2026-10-15", "27");
    await invoice(regInter, one(a), "2026-11-09");
    at("2026-11-25");
    await invoice(walkIn, one(zero), "2026-11-09", "29"); // exactly 1,00,000: small
    const gone = await invoice(walkIn, one(a, "5"), "2026-11-10", "27");
    ok(await cancelInvoice(owner, { id: gone.id, version: gone.version, reason: "qa wrong" }));
    await setCompany({ settings: { invoicePrefix: "QB" } });
    await invoice(walkIn, [{ itemId: zero, quantity: "1", unitPrice: "100000.01" }], "2026-11-12", "29"); // one paisa over
    await invoice(walkIn, [...one(a), ...one(blank), ...one(none)], "2026-11-12", "27");
    await setCompany({ gstRegistration: "COMPOSITION" });
    await invoice(walkIn, one(a), "2026-11-13", "27"); // bill of supply
    await setCompany({ gstRegistration: "REGULAR" });
    await credit(b2b.id, "100"); // price only
    await credit(lastMonth.id, "500"); // for last month's invoice
    at("2026-12-25");
    await prisma.item.update({ where: { id: blank }, data: { hsn: "9406" } });
    await prisma.contact.update({ where: { id: walkIn }, data: { taxId: "27AAAAA0000A1Z5" } }); // later: old invoices stay

    const r = ok(await gstReturn(owner, { month: "2026-11" }));
    expect(r).toMatchObject({ month: "2026-11", open: false, digits: 4, returnsWaiting: 0 });
    expect(r.split).toMatchObject({
      b2b: { taxable: "2900.00", cgst: "171.00", sgst: "171.00", igst: "180.00", total: "3422.00" },
      b2cLarge: { taxable: "100000.01", total: "100000.01" },
      b2cSmall: { taxable: "100800.00", cgst: "72.00", sgst: "72.00", igst: "0.00", total: "100944.00" },
      billOfSupply: { taxable: "1000.00", total: "1000.00" },
      total: { taxable: "204700.01", cgst: "243.00", sgst: "243.00", igst: "180.00" },
    });
    expect(r.invoices.map((x) => [x.class, x.doc, x.taxable])).toEqual([
      ["B2B", "INVOICE", "2000.00"], ["B2B", "INVOICE", "1000.00"], ["B2B", "SALE_CREDIT", "-100.00"], ["B2CL", "INVOICE", "100000.01"],
    ]);
    expect(r.b2c.map((x) => [x.stateCode, x.supplyType, x.rate, x.taxable])).toEqual([["27", "INTRA", "18.00", "800.00"], ["29", "INTER", "0.00", "100000.00"]]);

    // HSN: the same totals as the parts, price-only lines add no quantity, missing HSN is still counted.
    const sum = (k: "taxable" | "cgst" | "sgst" | "igst") => r.hsn.reduce((n, x) => n + Number(x[k]), 0).toFixed(2);
    expect([sum("taxable"), sum("cgst"), sum("sgst"), sum("igst")]).toEqual([r.split.total.taxable, r.split.total.cgst, r.split.total.sgst, r.split.total.igst]);
    expect(r.hsn).toContainEqual(expect.objectContaining({ section: "B2B", hsn: "9405", unitCode: "NOS", rate: "18.00", quantity: "3.000", taxable: "2900.00", fromItem: false }));
    expect(r.hsn).toContainEqual(expect.objectContaining({ section: "B2C", hsn: "9406", fromItem: true, taxable: "100.00" }));
    expect(r.hsn).toContainEqual(expect.objectContaining({ section: "B2C", hsn: null, unitCode: null, taxable: "200.00" }));
    expect(r.needsFixing).toMatchObject([{ itemName: "QA-NONE", noHsn: true, noUnit: true }]);

    // Documents: cancelled counted, last month's number in the middle noted, a prefix change gives two series.
    const invoices = r.documents.filter((d) => d.type === "INVOICE");
    expect(invoices.map((d) => [d.series.split("/")[0], d.total, d.cancelled, d.net, d.otherMonths])).toEqual([["INV", 4, 1, 3, 1], ["QB", 3, 0, 3, 0]]);
    expect(r.documents.find((d) => d.type === "SALE_CREDIT")).toMatchObject({ total: 2, cancelled: 0, net: 2 });

    const [month] = ok(await gstSummary(owner, { from: "2026-11-01", to: "2026-11-30" })).rows;
    expect(month).toMatchObject({ outTaxable: "203700.01", billOfSupplyValue: "1000.00", outCgst: "243.00", outSgst: "243.00", outIgst: "180.00" });

    const csv: string[][] = [];
    for await (const line of ok(await exportReport(owner, { report: "gst-hsn", month: "2026-11" })).rows) csv.push(line);
    expect(csv.at(-2)).toEqual(["Total", "", "", "", "", "", r.split.total.taxable, "243.00", "243.00", "180.00", r.split.total.total]);
    for (const report of ["gst-invoices", "gst-b2c", "gst-documents"]) {
      for await (const line of ok(await exportReport(owner, { report, month: "2026-11" })).rows) expect(line.length).toBeGreaterThan(0);
    }

    // Above 5 crore: 6 digits, so a 4-digit HSN needs fixing.
    await setCompany({ settings: { turnoverAbove5Cr: true } });
    expect(ok(await gstReturn(owner, { month: "2026-11" })).needsFixing.length).toBeGreaterThan(1);
  });

  it("is for owner and admin, one month at a time", async () => {
    expect(await gstReturn(staff, {})).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await exportReport(staff, { report: "gst-hsn" })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await gstReturn(owner, { month: "2026-13" })).toMatchObject({ ok: false, error: { code: "INVALID", field: "month" } });
    expect(ok(await gstReturn(owner, {})).month).toBe("2026-11");
  });
});
