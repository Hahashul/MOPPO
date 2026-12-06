import { describe, expect, it } from "vitest";
import { financialYear, formatNumber } from "./numbering";

describe("financial year, by India's clock", () => {
  it("31 March is the old year; 1 April starts the new one", () => {
    expect(financialYear(new Date("2027-03-31T18:29:59Z"))).toBe("2026-27"); // 23:59:59 IST on 31 Mar
    expect(financialYear(new Date("2027-03-31T18:30:00Z"))).toBe("2027-28"); // 00:00 IST on 1 Apr
    expect(financialYear(new Date("2026-04-01T00:00:00+05:30"))).toBe("2026-27");
  });
  it("January to March belong to the year that began the April before", () => {
    expect(financialYear(new Date("2027-01-15T10:00:00Z"))).toBe("2026-27");
    expect(financialYear(new Date("2026-12-06T10:00:00Z"))).toBe("2026-27");
  });
  it("crosses the century in two digits", () => {
    expect(financialYear(new Date("2099-06-01T00:00:00Z"))).toBe("2099-00");
  });
});

describe("number format", () => {
  it("pads to 4 digits and grows after 9999", () => {
    expect(formatNumber("PUR", "2026-27", 1)).toBe("PUR/2026-27/0001");
    expect(formatNumber("PUR", "2026-27", 9999)).toBe("PUR/2026-27/9999");
    expect(formatNumber("PUR", "2026-27", 10000)).toBe("PUR/2026-27/10000");
  });
});
