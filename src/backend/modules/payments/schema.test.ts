import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { MODES, SERIES, keys, moneyOf, netOf, recordInput, todayIst } from "./schema";

describe("moneyOf", () => {
  it("accepts a positive amount with up to 2 decimals", () => {
    expect(moneyOf("100")?.toString()).toBe("100");
    expect(moneyOf(" 0.05 ")?.toString()).toBe("0.05");
    expect(moneyOf("999999999999.99")?.toString()).toBe("999999999999.99");
  });
  it("refuses zero, negatives, 3 decimals, text and too big", () => {
    for (const v of ["0", "0.00", "-1", "1.234", "abc", "", "1e3", "1000000000000"]) expect(moneyOf(v), v).toBeNull();
  });
});

describe("netOf", () => {
  it("is due less on account, negative when the contact is ahead", () => {
    expect(netOf(new Prisma.Decimal("100"), new Prisma.Decimal("30")).toString()).toBe("70");
    expect(netOf(new Prisma.Decimal("0"), new Prisma.Decimal("30")).toString()).toBe("-30");
  });
});

describe("todayIst", () => {
  it("uses India's clock", () => {
    expect(todayIst(new Date("2026-12-19T19:00:00Z"))).toBe("2026-12-20");
    expect(todayIst(new Date("2026-12-19T10:00:00Z"))).toBe("2026-12-19");
  });
});

describe("constants", () => {
  it("builds the request key and has a series per direction", () => {
    expect(keys.newPayment("abc")).toBe("PAY_NEW:abc");
    expect(SERIES.RECEIVED.prefix).toBe("RCT");
    expect(SERIES.PAID.prefix).toBe("PMT");
    expect(MODES).toContain("UPI");
  });
});

describe("recordInput", () => {
  const base = { requestId: "7d9f6b0e-1c1a-4f6e-9a5b-0a1b2c3d4e5f", direction: "RECEIVED", contactId: "c1", amount: "10", mode: "CASH", paidOn: "2026-12-10" };
  it("defaults the optional fields", () => {
    const r = recordInput.parse(base);
    expect(r).toMatchObject({ reference: "", note: "", allocations: [], dryRun: false });
  });
  it("rejects a bad id, direction, date and long text", () => {
    expect(recordInput.safeParse({ ...base, requestId: "x" }).success).toBe(false);
    expect(recordInput.safeParse({ ...base, direction: "BOTH" }).success).toBe(false);
    expect(recordInput.safeParse({ ...base, paidOn: "2026-02-30" }).success).toBe(false);
    expect(recordInput.safeParse({ ...base, reference: "x".repeat(61) }).success).toBe(false);
    expect(recordInput.safeParse({ ...base, note: "x".repeat(501) }).success).toBe(false);
  });
});
