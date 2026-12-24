import { describe, expect, it } from "vitest";
import { csvCell, csvLine, csvStream } from "./csv";
import { exportAllowed } from "./service";
import { addDays, fyStart, istEnd, istStart, monthsOf, rangeOf, statementInput } from "./schema";

describe("dates on India's clock", () => {
  it("starts a day at 18:30 UTC of the day before", () => {
    expect(istStart("2026-04-01").toISOString()).toBe("2026-03-31T18:30:00.000Z");
    expect(istEnd("2026-04-30").toISOString()).toBe("2026-04-30T18:30:00.000Z");
  });
  it("finds the financial year start on both sides of 1 April", () => {
    expect(fyStart("2026-03-31")).toBe("2025-04-01");
    expect(fyStart("2026-04-01")).toBe("2026-04-01");
    expect(fyStart("2026-12-20")).toBe("2026-04-01");
  });
  it("defaults to the financial year so far", () => {
    expect(rangeOf({}, new Date("2026-12-20T10:00:00Z"))).toEqual({ from: "2026-04-01", to: "2026-12-20" });
    // 19:00 UTC on 31 March is already 1 April in India
    expect(rangeOf({}, new Date("2026-03-31T19:00:00Z"))).toEqual({ from: "2026-04-01", to: "2026-04-01" });
  });
  it("refuses a reversed range and one longer than 731 days", () => {
    expect(() => rangeOf({ from: "2026-05-02", to: "2026-05-01" })).toThrow();
    expect(rangeOf({ from: "2024-01-01", to: addDays("2024-01-01", 731) }).to).toBe("2026-01-01");
    expect(() => rangeOf({ from: "2024-01-01", to: addDays("2024-01-01", 732) })).toThrow();
  });
  it("lists every month the range touches", () => {
    expect(monthsOf({ from: "2025-11-15", to: "2026-02-01" })).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(monthsOf({ from: "2026-03-31", to: "2026-03-31" })).toEqual(["2026-03"]);
  });
  it("rejects a date that is not a real day", () => {
    expect(statementInput.safeParse({ contactId: "c", from: "2026-02-30" }).success).toBe(false);
    expect(statementInput.safeParse({ contactId: "c", from: "2026-02-28" }).success).toBe(true);
  });
});

describe("csv", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("Rao, Sons")).toBe('"Rao, Sons"');
    expect(csvCell("Rao; Sons")).toBe('"Rao; Sons"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvCell("plain")).toBe("plain");
  });
  it("guards text that starts like a formula", () => {
    for (const bad of ["=1+1", "+cmd", "-cmd", "@sum", "\tx", "\rx"]) expect(csvCell(bad).replace(/"/g, "").startsWith("'")).toBe(true);
    expect(csvCell("=HYPERLINK(\"x\",\"y\")")).toBe(`"'=HYPERLINK(""x"",""y"")"`);
  });
  it("leaves numbers, including negative ones, alone", () => {
    expect(csvCell("-12.50")).toBe("-12.50");
    expect(csvCell("1200.00")).toBe("1200.00");
    expect(csvCell("-12.5kg")).toBe("'-12.5kg");
  });
  it("ends lines with CRLF and starts the file with a BOM", async () => {
    expect(csvLine(["a", "b"])).toBe("a,b\r\n");
    const out: string[] = [];
    async function* rows() { yield ["h"]; yield ["1"]; }
    for await (const c of csvStream(rows())) out.push(c);
    expect(out.join("")).toBe("\uFEFFh\r\n1\r\n");
  });
});

describe("export rate limit", () => {
  it("allows 10 a minute per user, then lets them through again", () => {
    const t = 1_000_000;
    for (let i = 0; i < 10; i++) expect(exportAllowed("u-rate", t + i)).toBe(true);
    expect(exportAllowed("u-rate", t + 10)).toBe(false);
    expect(exportAllowed("other", t + 10)).toBe(true);
    expect(exportAllowed("u-rate", t + 61_000)).toBe(true);
  });
});
