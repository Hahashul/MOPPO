import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { changeOf, chartDates, dashboardRange } from "./range";

const d = (n: number) => new Prisma.Decimal(n);

describe("dashboard dates", () => {
  it("compares with the same days before, also over short months and the year end", () => {
    expect(dashboardRange({}, "2026-03-31").previous).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(dashboardRange({ range: "last-month" }, "2026-03-15")).toMatchObject({ range: { from: "2026-02-01", to: "2026-02-28" }, previous: { from: "2026-01-01", to: "2026-01-31" } });
    expect(dashboardRange({ range: "year" }, "2027-03-31")).toMatchObject({ range: { from: "2026-04-01", to: "2027-03-31" }, previous: { from: "2025-04-01", to: "2026-03-31" } });
    expect(dashboardRange({ range: "year" }, "2026-04-01")).toMatchObject({ range: { from: "2026-04-01" }, previous: { from: "2025-04-01", to: "2025-04-01" } });
    expect(dashboardRange({ range: "today" }, "2026-04-01").previous).toEqual({ from: "2026-03-31", to: "2026-03-31" });
    expect(dashboardRange({ from: "2026-05-10", to: "2026-05-01" }, "2026-05-20").range.key).toBe("month");
  });

  it("shows 14 days under a week and months over 31 days", () => {
    expect(chartDates({ from: "2026-05-01", to: "2026-05-01" })).toMatchObject({ last14: true, monthly: false });
    expect(chartDates({ from: "2026-05-01", to: "2026-05-01" }).dates).toHaveLength(14);
    expect(chartDates({ from: "2026-04-15", to: "2026-05-16" })).toEqual({ dates: ["2026-04", "2026-05"], monthly: true, last14: false });
  });

  it("words the change", () => {
    expect(changeOf(d(5), d(0))).toEqual({ kind: "none" });
    expect(changeOf(d(1005), d(1000))).toEqual({ kind: "same" });
    expect(changeOf(d(88), d(100))).toEqual({ kind: "less", percent: 12 });
    expect(changeOf(d(2000), d(100))).toEqual({ kind: "over-ten-times" });
    expect(changeOf(d(100), d(-50), true)).toEqual({ kind: "more", amount: "150.00" });
  });
});
