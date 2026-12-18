import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { amendInput, cancelInput, keys, lineNoOfKey, listSalesInput, priceSale, saveDraftInput } from "./schema";

const D = (v: string) => new Prisma.Decimal(v);
const line = { quantity: D("10"), unitPrice: D("100"), taxRate: D("18") };
const requestId = "0b0e8e5a-6f0e-4b43-9d52-0d5b2f2c9a11";
const base = { contactId: "c1", invoiceDate: "2026-12-01", lines: [{ itemId: "i1", quantity: "2" }], requestId };

describe("priceSale", () => {
  it("same state: CGST and SGST halves; totals are sums of the lines", () => {
    const s = priceSale([line, { quantity: D("3"), unitPrice: D("33.33"), taxRate: D("5") }], "INTRA");
    expect(s.lines.map((l) => l.taxable.toString())).toEqual(["1000", "99.99"]);
    expect(s.cgst.toString()).toBe("92.5");
    expect(s.sgst.toString()).toBe("92.5");
    expect(s.igst.toString()).toBe("0");
    expect(s.subtotal.toString()).toBe("1099.99");
    expect(s.total.toString()).toBe("1284.99");
  });

  it("other state: all IGST", () => {
    const s = priceSale([line], "INTER");
    expect([s.cgst, s.sgst, s.igst].map(String)).toEqual(["0", "0", "180"]);
    expect(s.total.toString()).toBe("1180");
  });

  it("bill of supply: no tax at all, the rate is kept", () => {
    const s = priceSale([line], "NONE");
    expect([s.cgst, s.sgst, s.igst].map(String)).toEqual(["0", "0", "0"]);
    expect(s.total.toString()).toBe("1000");
    expect(s.lines[0].taxRate.toString()).toBe("18");
  });

  it("rounds half up to 2 decimals", () => {
    const s = priceSale([{ quantity: D("1"), unitPrice: D("0.25"), taxRate: D("18") }], "INTER"); // 0.045 -> 0.05
    expect(s.igst.toString()).toBe("0.05");
    expect(priceSale([{ quantity: D("1.5"), unitPrice: D("0.01"), taxRate: D("0") }], "INTRA").subtotal.toString()).toBe("0.02"); // 0.015
  });
});

describe("keys", () => {
  it("are distinct per invoice, step and line", () => {
    expect(keys.stockOut("s", 2)).toBe("SALE:s:2");
    expect(keys.amendOut("s", 1, 2)).not.toBe(keys.amendBack("s", 1, 2));
    expect(keys.cancelBack("s", 0, 1)).not.toBe(keys.cancelBack("s", 1, 1));
    expect(lineNoOfKey(keys.amendOut("s", 3, 7))).toBe(7);
  });
});

describe("inputs", () => {
  it("a draft needs customer, date and requestId or id+version (but a preview doesn't)", () => {
    expect(saveDraftInput.safeParse(base).success).toBe(true);
    expect(saveDraftInput.safeParse({ ...base, contactId: "" }).success).toBe(false);
    expect(saveDraftInput.safeParse({ ...base, requestId: undefined }).success).toBe(false);
    expect(saveDraftInput.safeParse({ ...base, requestId: undefined, id: "s1" }).success).toBe(false);
    expect(saveDraftInput.safeParse({ ...base, requestId: undefined, id: "s1", version: 2 }).success).toBe(true);
    expect(saveDraftInput.safeParse({ lines: base.lines, dryRun: true }).success).toBe(true);
  });

  it("rejects bad quantities, prices, rates and dates", () => {
    const lines = (l: object) => ({ ...base, lines: [{ itemId: "i1", quantity: "1", ...l }] });
    expect(saveDraftInput.safeParse(lines({ quantity: "0" })).success).toBe(false);
    expect(saveDraftInput.safeParse(lines({ quantity: "-1" })).success).toBe(false);
    expect(saveDraftInput.safeParse(lines({ unitPrice: "1.234" })).success).toBe(false);
    expect(saveDraftInput.safeParse(lines({ taxRate: "101" })).success).toBe(false);
    expect(saveDraftInput.safeParse({ ...base, invoiceDate: "2026-02-31" }).success).toBe(false);
  });

  it("amend and cancel take a reason of 200 at most; read filters fall back", () => {
    expect(amendInput.safeParse({ id: "s", version: 2, contactId: "c", lines: [], reason: "x".repeat(201) }).success).toBe(false);
    expect(cancelInput.safeParse({ id: "s", version: 2, reason: "wrong party" }).success).toBe(true);
    expect(listSalesInput.parse({ status: "nope", page: "-3", sort: "x" })).toMatchObject({ status: "all", page: 1, sort: "newest" });
  });
});
