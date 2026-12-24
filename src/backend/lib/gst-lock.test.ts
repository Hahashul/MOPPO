import { describe, expect, it } from "vitest";
import { closedReason, closedUpTo } from "./gst-lock";
import { isSlab, oldRateWarning } from "./gst";

const none = { settings: null };
const filed = (month: string) => ({ settings: { gstFiledUpTo: month } });

describe("closed GST months", () => {
  it("closes a month after the 10th of the next one", () => {
    expect(closedUpTo(none, "2026-12-10")).toBe("2026-10-31");
    expect(closedUpTo(none, "2026-12-11")).toBe("2026-11-30");
  });

  it("works across the year end and on 31 March", () => {
    expect(closedUpTo(none, "2027-01-10")).toBe("2026-11-30");
    expect(closedUpTo(none, "2027-01-11")).toBe("2026-12-31");
    expect(closedUpTo(none, "2027-03-31")).toBe("2027-02-28");
    expect(closedUpTo(none, "2027-04-10")).toBe("2027-02-28");
    expect(closedUpTo(none, "2027-04-11")).toBe("2027-03-31");
  });

  it("closes sooner with GST filed up to, and never opens what the calendar closed", () => {
    expect(closedUpTo(filed("2026-11"), "2026-12-05")).toBe("2026-11-30");
    expect(closedUpTo(filed("2026-01"), "2026-12-05")).toBe("2026-10-31");
  });

  it("says why", () => {
    expect(closedReason(none, "2026-11-30", "2026-12-11")).toBe("GST month closed on 10 Dec.");
    expect(closedReason(none, "2025-11-30", "2026-12-11")).toBe("GST month closed on 10 Dec 2025.");
    expect(closedReason(none, "2026-11-30", "2026-12-10")).toBeNull();
    expect(closedReason(filed("2026-11"), "2026-11-01", "2026-12-05")).toBe("GST is filed up to Nov 2026, so that month is closed.");
    expect(closedReason(filed("2026-11"), "2026-12-01", "2026-12-05")).toBeNull();
  });
});

describe("GST rates", () => {
  it("offers 40 and keeps 12 and 28 with a warning from 22 Sep 2025", () => {
    expect(["40", "12.00", "28"].every(isSlab)).toBe(true);
    expect(isSlab("7")).toBe(false);
    expect(oldRateWarning("12", "2025-09-22")).toMatch(/12%/);
    expect(oldRateWarning("28", "2025-09-21")).toBeNull();
    expect(oldRateWarning("18", "2026-01-01")).toBeNull();
  });
});
