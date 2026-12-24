import { expect, test } from "vitest";
import { changeText, pointLabel, rupees, wholeRupees } from "./format";

test("dashboard figures and change words", () => {
  expect(wholeRupees("420000.40")).toBe("₹4,20,000");
  expect(wholeRupees("11800000.00")).toBe("₹1.18 Cr");
  expect(rupees("-1200.00")).toBe("−₹1,200.00");
  expect(changeText({ kind: "more", percent: 12 }, "month").text).toBe("↑ 12% more than the same days last month");
  expect(changeText({ kind: "more", amount: "12000.00" }, "year").text).toBe("↑ ₹12,000 more than the period before");
  expect([pointLabel("2026-12-04"), pointLabel("2026-12")]).toEqual(["4 Dec", "Dec 2026"]);
});
