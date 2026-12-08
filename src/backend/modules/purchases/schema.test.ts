import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  cancelInput,
  copyInput,
  isMismatch,
  keys,
  listPurchasesInput,
  priceBill,
  receiveInput,
  saveDraftInput,
  wholeNumberMessage,
} from "./schema";

const D = (v: string) => new Prisma.Decimal(v);
const line = { quantity: D("10"), rate: D("100"), discountPercent: D("0"), taxRate: D("18") };
const requestId = "0b0e8e5a-6f0e-4b43-9d52-0d5b2f2c9a11";
const base = { supplierId: "s1", billNo: "A-1", billDate: "2026-12-01", lines: [{ itemId: "i1", quantity: "2", rate: "10.50" }], requestId };

describe("priceBill", () => {
  it("same state: CGST and SGST halves, totals are sums of the lines", () => {
    const b = priceBill([line, { ...line, quantity: D("3"), rate: D("33.33"), taxRate: D("5") }], "INTRA", null);
    if (isMismatch(b)) throw new Error("unexpected mismatch");
    expect(b.lines.map((l) => l.taxable.toString())).toEqual(["1000", "99.99"]);
    expect(b.cgst.toString()).toBe("92.5"); // 90 + 2.50 (2.4998 rounds to 2.50)
    expect(b.sgst.toString()).toBe("92.5");
    expect(b.igst.toString()).toBe("0");
    expect(b.subtotal.toString()).toBe("1099.99");
    expect(b.total.toString()).toBe("1284.99");
    expect(b.roundOff.toString()).toBe("0");
  });

  it("other state: IGST only", () => {
    const b = priceBill([line], "INTER", null);
    if (isMismatch(b)) throw new Error("unexpected mismatch");
    expect([b.cgst.toString(), b.sgst.toString(), b.igst.toString(), b.total.toString()]).toEqual(["0", "0", "180", "1180"]);
  });

  it("applies the discount before GST", () => {
    const b = priceBill([{ ...line, discountPercent: D("10") }], "INTRA", null);
    if (isMismatch(b)) throw new Error("unexpected mismatch");
    expect([b.subtotal.toString(), b.total.toString()]).toEqual(["900", "1062"]);
  });

  it("a printed total within ₹1 becomes the round-off; further apart is a mismatch", () => {
    const near = priceBill([line], "INTRA", D("1180.40"));
    if (isMismatch(near)) throw new Error("unexpected mismatch");
    expect([near.roundOff.toString(), near.total.toString()]).toEqual(["0.4", "1180.4"]);
    const far = priceBill([line], "INTRA", D("1182"));
    expect(isMismatch(far) && far.mismatch.computed.toString()).toBe("1180");
  });
});

describe("save input", () => {
  it("a new bill needs a requestId, an existing one an id and version", () => {
    expect(saveDraftInput.safeParse(base).success).toBe(true);
    expect(saveDraftInput.safeParse({ ...base, requestId: undefined }).error?.issues[0].path).toEqual(["requestId"]);
    expect(saveDraftInput.safeParse({ ...base, requestId: undefined, id: "p1" }).error?.issues[0].path).toEqual(["version"]);
    expect(saveDraftInput.safeParse({ ...base, requestId: undefined, id: "p1", version: 2 }).success).toBe(true);
  });

  it("a preview may leave the bill number and date empty; a save may not", () => {
    const empty = { ...base, billNo: "", billDate: "" };
    expect(saveDraftInput.safeParse({ ...empty, dryRun: true }).success).toBe(true);
    expect(saveDraftInput.safeParse(empty).error?.issues[0]).toMatchObject({ path: ["billNo"], message: "Enter the supplier's bill number." });
  });

  it("checks quantities, rates, percents, dates and the printed total with plain messages", () => {
    const bad = (over: object) => saveDraftInput.safeParse({ ...base, ...over }).error?.issues[0];
    expect(bad({ lines: [{ itemId: "i1", quantity: "0", rate: "1" }] })?.path).toEqual(["lines", 0, "quantity"]);
    expect(bad({ lines: [{ itemId: "i1", quantity: "1", rate: "-1" }] })?.path).toEqual(["lines", 0, "rate"]);
    expect(bad({ lines: [{ itemId: "i1", quantity: "1", rate: "1", discountPercent: "101" }] })?.path).toEqual(["lines", 0, "discountPercent"]);
    expect(bad({ lines: [{ itemId: "i1", quantity: "1", rate: "1", taxRate: "x" }] })?.path).toEqual(["lines", 0, "taxRate"]);
    expect(bad({ billDate: "2026-02-30" })?.message).toBe("Enter a valid bill date.");
    expect(bad({ printedTotal: "12.345" })?.path).toEqual(["printedTotal"]);
  });

  it("the discount defaults to 0 and the GST rate to the item's (left out)", () => {
    const r = saveDraftInput.parse(base);
    expect(r.lines[0]).toMatchObject({ discountPercent: "0" });
    expect(r.lines[0].taxRate).toBeUndefined();
  });
});

describe("other inputs", () => {
  it("the whole-number refusal names the unit in the plural", () => {
    expect(["Piece", "Box", "Bunch", "Pcs"].map((u) => wholeNumberMessage(u).split(" ")[0])).toEqual(["Pieces", "Boxes", "Bunches", "Pcs"]);
  });

  it("cancel needs a reason except for a preview", () => {
    expect(cancelInput.safeParse({ id: "p1", version: 3 }).error?.issues[0].path).toEqual(["reason"]);
    expect(cancelInput.safeParse({ id: "p1", version: 3, dryRun: true }).success).toBe(true);
    expect(cancelInput.safeParse({ id: "p1", version: 3, reason: "Wrong supplier" }).success).toBe(true);
  });

  it("receive and copy check their ids", () => {
    expect(receiveInput.safeParse({ id: "p1" }).error?.issues[0].path).toEqual(["version"]);
    expect(copyInput.safeParse({ id: "p1", requestId: "nope" }).success).toBe(false);
  });

  it("list filters fall back to the defaults when mistyped", () => {
    expect(listPurchasesInput.parse({ status: "bogus", sort: 3, page: "-2", from: "yesterday" })).toMatchObject({
      status: "all", sort: "newest", page: 1, from: undefined,
    });
  });

  it("idempotency keys follow refType:refId:lineNo", () => {
    expect(keys.stockIn("p1", 2)).toBe("PURCHASE:p1:2");
    expect(keys.stockOut("p1", 2)).toBe("PURCHASE_CANCEL:p1:2");
    expect(keys.newPurchase("r")).toBe("PURCHASE_NEW:r");
  });
});

describe("GST as printed on the supplier's bill", () => {
  const small = { ...line, quantity: D("1"), rate: D("10") }; // CGST 0.90
  const priced = (entered: Parameters<typeof priceBill>[3], lines = [small, line], printed: string | null = null) => {
    const b = priceBill(lines, "INTRA", printed ? D(printed) : null, entered);
    if (isMismatch(b)) throw new Error("unexpected mismatch");
    return b;
  };

  it("puts the difference on the line with the most of that tax; round-off applies on top", () => {
    const b = priced({ cgst: D("91.50"), sgst: null }, [small, line], "1193");
    expect(b.lines.map((l) => [l.cgst.toString(), l.sgst.toString(), l.total.toString()])).toEqual([
      ["0.9", "0.9", "11.8"],
      ["90.6", "90", "1180.6"],
    ]);
    expect([b.cgst, b.sgst, b.computed, b.roundOff, b.total].map(String)).toEqual(["91.5", "90.9", "1192.4", "0.6", "1193"]);
  });

  it("never takes a line's tax below 0", () => {
    const b = priced({ cgst: D("1.70") }, [small, small, small]);
    expect(b.lines.map((l) => l.cgst.toString())).toEqual(["0", "0.8", "0.9"]);
    expect(b.cgst.toString()).toBe("1.7");
  });

  it("refuses more than ₹1 apart, or any figure for a tax the bill doesn't have", () => {
    for (const entered of [{ cgst: D("91.91") }, { igst: D("0.50") }]) {
      expect(isMismatch(priceBill([small, line], "INTRA", null, entered))).toBe(true);
    }
    expect(priced({ cgst: D("91.90"), igst: D("0") }).cgst.toString()).toBe("91.9");
  });
});
