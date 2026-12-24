import { describe, expect, it } from "vitest";
import { dueDayOf, isOverdue } from "./due";

describe("due day", () => {
  it("uses the invoice's own due date when it has one", () => {
    expect(dueDayOf("2026-12-01", "2026-12-10")).toBe("2026-12-10");
  });

  it("without one, falls due 30 days after the invoice date", () => {
    expect(dueDayOf("2026-12-01", null)).toBe("2026-12-31");
  });

  it("the 30 days cross a month and a year end", () => {
    expect(dueDayOf("2026-12-20", null)).toBe("2027-01-19");
  });
});

describe("overdue", () => {
  const dueDay = dueDayOf("2026-12-01", null); // 2026-12-31

  it("the 30th day is not overdue yet; the day after is", () => {
    expect(isOverdue({ dueDay, open: true, today: "2026-12-30" })).toBe(false);
    expect(isOverdue({ dueDay, open: true, today: "2026-12-31" })).toBe(false);
    expect(isOverdue({ dueDay, open: true, today: "2027-01-01" })).toBe(true);
  });

  it("with a due date set, that date decides, not the 30 days", () => {
    const set = dueDayOf("2026-12-01", "2026-12-05");
    expect(isOverdue({ dueDay: set, open: true, today: "2026-12-05" })).toBe(false);
    expect(isOverdue({ dueDay: set, open: true, today: "2026-12-06" })).toBe(true);
  });

  it("money already paid (nothing open) is never overdue", () => {
    expect(isOverdue({ dueDay, open: false, today: "2027-06-01" })).toBe(false);
  });
});
