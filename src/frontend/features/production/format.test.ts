import { describe, expect, it } from "vitest";
import { qty } from "./format";

describe("qty", () => {
  it("drops trailing zeros after the point only", () => {
    expect(qty("2.500")).toBe("2.5");
    expect(qty("100.000")).toBe("100");
    expect(qty("100")).toBe("100");
    expect(qty("0.250")).toBe("0.25");
  });
});
