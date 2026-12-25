import { describe, expect, it } from "vitest";
import { parseDate, prettyDate, slashDate } from "./date-parse";

const today = "2026-12-25";
const read = (text: string, limits: { min?: string; max?: string } = {}) => parseDate(text, { today, ...limits });

describe("parseDate", () => {
  it("reads day first in the usual shapes", () => {
    for (const text of ["5/12/2026", "5-12-26", "5.12.26", "5 12 26", "05122026", "051226", "5 dec 2026", "5 Dec 2026", "2026-12-05", "5/12", "5 dec"]) {
      expect(read(text), text).toEqual({ iso: "2026-12-05" });
    }
  });

  it("picks the nearest year the box allows", () => {
    expect(read("5/1")).toEqual({ iso: "2027-01-05" });
    expect(read("5/1", { max: today })).toEqual({ iso: "2026-01-05" });
  });

  it("handles 29 February", () => {
    expect(read("29/2/2028")).toEqual({ iso: "2028-02-29" });
    expect(read("29/2/2027")).toEqual({ error: "February 2027 has 28 days." });
    expect(read("29/2")).toEqual({ error: "Add the year for 29 February." });
  });

  it("says what is wrong", () => {
    expect(read("32/12")).toEqual({ error: "Type a date like 5/12 or 5/12/2026." });
    expect(read("abc")).toEqual({ error: "Type a date like 5/12 or 5/12/2026." });
    expect(read("12/25/2026")).toEqual({ error: "There is no month 25. Type the day first." });
  });

  it("writes the box's two looks", () => {
    expect(prettyDate("2026-12-05")).toBe("5 Dec 2026");
    expect(slashDate("2026-12-05")).toBe("05/12/2026");
  });
});
