import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { perUnit, round2, round4, roundOffFor } from "./money";

const D = (v: string) => new Prisma.Decimal(v);

describe("rounding", () => {
  it.each([
    ["0.004", "0"],
    ["0.005", "0.01"],
    ["1.005", "1.01"], // a float gives 1
    ["2.675", "2.68"], // a float gives 2.67
    ["-0.005", "-0.01"],
    ["10", "10"],
  ])("round2(%s) = %s", (v, want) => expect(round2(v).toString()).toBe(want));

  it("round4 is half-up at the 5th decimal", () => {
    expect(round4("0.00005").toString()).toBe("0.0001");
    expect(round4("0.00004").toString()).toBe("0");
  });

  it("price per unit spreads an amount over a quantity", () => {
    expect(perUnit(D("100"), D("3"), 2).toString()).toBe("33.33");
    expect(perUnit(D("100"), D("3"), 4).toString()).toBe("33.3333");
    expect(perUnit(D("1000"), D("0.5"), 2).toString()).toBe("2000");
  });
});

describe("round-off against the printed bill total", () => {
  it("is printed minus computed within ±1.00", () => {
    expect(roundOffFor(D("100.60"), D("100"))?.toString()).toBe("0.6");
    expect(roundOffFor(D("99.40"), D("100"))?.toString()).toBe("-0.6");
    expect(roundOffFor(D("101"), D("100"))?.toString()).toBe("1");
    expect(roundOffFor(D("100"), D("100"))?.toString()).toBe("0");
  });
  it("is null beyond ±1.00", () => {
    expect(roundOffFor(D("101.01"), D("100"))).toBeNull();
    expect(roundOffFor(D("98.99"), D("100"))).toBeNull();
    expect(roundOffFor(D("101.50"), D("100"))).toBeNull();
  });
});
