import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { chargesGst, claimsInputTax, costBase, lineAmounts, lineTax, supplyTypeFor } from "./gst";
import { GST_STATES, gstinProblem, isGstin, stateCodeOf } from "./gstin";

const D = (v: string) => new Prisma.Decimal(v);
const MH = "27AAAAA0000A1Z5"; // made-up, valid format, Maharashtra
const GJ = "24AAAAA0000A1Z5"; // Gujarat

describe("GSTIN", () => {
  it("accepts the format and reads the state", () => {
    expect(isGstin(MH)).toBe(true);
    expect(stateCodeOf(MH)).toBe("27");
    expect(stateCodeOf("07AAAAA0000A1Z5")).toBe("07");
  });
  it.each(["", "27AAAAA0000A1Z", "27aaaaa0000a1z5", "27AAAAA0000A0Z5", "27AAAAA0000A1X5", "AAAAAAA0000A1Z5", "25AAAAA0000A1Z5"])(
    "refuses %j",
    (v) => expect(isGstin(v)).toBe(false)
  );
  it("a GSTIN and state that don't match are refused with both names", () => {
    expect(gstinProblem(MH, "24")).toBe("This GSTIN is from Maharashtra (27), but the state is Gujarat (24).");
    expect(gstinProblem(MH, "27")).toBeNull();
    expect(gstinProblem(MH, null)).toBeNull();
    expect(gstinProblem("nope", "27")).toBe("This isn't a valid GSTIN. It has 15 characters, like 27ABCDE1234F1Z5.");
  });
  it("lists 37 states and territories", () => {
    expect(Object.keys(GST_STATES)).toHaveLength(37);
  });
});

describe("supply type", () => {
  it("a supplier GSTIN decides it", () => {
    expect(supplyTypeFor("27", MH)).toBe("INTRA");
    expect(supplyTypeFor("27", GJ)).toBe("INTER");
  });
  it("is null (the person chooses) without a valid supplier GSTIN", () => {
    expect(supplyTypeFor("27", null)).toBeNull();
    expect(supplyTypeFor("27", "junk")).toBeNull();
    expect(supplyTypeFor(null, MH)).toBeNull();
  });
});

describe("line maths", () => {
  const base = { quantity: D("10"), rate: D("100"), discountPercent: D("10"), taxRate: D("18") };
  it("same state: discount, then half the GST each as CGST and SGST", () => {
    const l = lineAmounts({ ...base, supply: "INTRA" });
    expect([l.taxable, l.cgst, l.sgst, l.igst, l.total].map(String)).toEqual(["900", "81", "81", "0", "1062"]);
  });
  it("other state: all IGST", () => {
    const l = lineAmounts({ ...base, supply: "INTER" });
    expect([l.taxable, l.cgst, l.sgst, l.igst, l.total].map(String)).toEqual(["900", "0", "0", "162", "1062"]);
  });
  it("rounds each amount to paise, half-up", () => {
    // 0.333 x 3.33 = 1.10889 -> 1.11; 1.11 x 5% / 2 = 0.02775 -> 0.03 each
    const l = lineAmounts({ quantity: D("0.333"), rate: D("3.33"), discountPercent: D("0"), taxRate: D("5"), supply: "INTRA" });
    expect([l.taxable, l.cgst, l.sgst].map(String)).toEqual(["1.11", "0.03", "0.03"]);
    expect(lineTax(D("1.25"), D("5"), "INTRA").cgst.toString()).toBe("0.03");
  });
  it("no discount and 0% GST leave the amount alone", () => {
    const l = lineAmounts({ quantity: D("2.5"), rate: D("40"), discountPercent: D("0"), taxRate: D("0"), supply: "INTRA" });
    expect(l.total.toString()).toBe("100");
  });
});

describe("cost base by registration", () => {
  const intra = lineAmounts({ quantity: D("10"), rate: D("100"), discountPercent: D("0"), taxRate: D("18"), supply: "INTRA" });
  const inter = lineAmounts({ quantity: D("10"), rate: D("100"), discountPercent: D("0"), taxRate: D("18"), supply: "INTER" });
  it("Regular leaves the GST out (input tax credit)", () => {
    expect(costBase(intra, "REGULAR").toString()).toBe("1000");
    expect(costBase(inter, "REGULAR").toString()).toBe("1000");
  });
  it("Composition and Not registered add the GST to the cost", () => {
    for (const r of ["COMPOSITION", "UNREGISTERED"] as const) {
      expect(costBase(intra, r).toString()).toBe("1180");
      expect(costBase(inter, r).toString()).toBe("1180");
    }
  });
  it("only Regular claims and charges GST", () => {
    expect([claimsInputTax("REGULAR"), claimsInputTax("COMPOSITION"), claimsInputTax("UNREGISTERED")]).toEqual([true, false, false]);
    expect([chargesGst("REGULAR"), chargesGst("COMPOSITION"), chargesGst("UNREGISTERED")]).toEqual([true, false, false]);
  });
});
