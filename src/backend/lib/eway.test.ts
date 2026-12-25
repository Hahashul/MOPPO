import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { ewayLimit, ewayMayBeNeeded } from "./eway";

const goods = (total: string, hsn = "9405") => [{ hsn, lineTotal: new Prisma.Decimal(total) }];
const to = (placeStateCode: string, total: string, extra: { jobWork?: boolean; limit?: number; hsn?: string } = {}) =>
  ewayMayBeNeeded({ lines: goods(total, extra.hsn), companyStateCode: "27", placeStateCode, limit: extra.limit ?? 100_000, jobWork: extra.jobWork });

describe("e-way bill hint", () => {
  it("another state: over ₹50,000, not at it", () => {
    expect(to("24", "50000")).toBe(false);
    expect(to("24", "50000.01")).toBe(true);
  });

  it("inside the state: the company's limit", () => {
    expect(to("27", "100000")).toBe(false);
    expect(to("27", "100000.01")).toBe(true);
    expect(to("27", "50000.01", { limit: 50_000 })).toBe(true);
    expect([ewayLimit(null, "27"), ewayLimit({}, "24"), ewayLimit({ ewayBillLimit: "75000" }, "27")]).toEqual([100_000, 50_000, 75_000]);
  });

  it("job work to another state at any value; services never count", () => {
    expect(to("24", "1", { jobWork: true })).toBe(true);
    expect(to("27", "1", { jobWork: true })).toBe(false);
    expect(to("24", "900000", { hsn: "998313" })).toBe(false);
  });
});
