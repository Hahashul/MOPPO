import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  cancelInput,
  completeInput,
  createOrderInput,
  createRecipeInput,
  findLoop,
  keys,
  scaleQuantity,
  updateRecipeInput,
} from "./schema";

const D = (v: string) => new Prisma.Decimal(v);
const requestId = "0b0e8e5a-6f0e-4b43-9d52-0d5b2f2c9a11";

describe("scaleQuantity", () => {
  it("scales from the recipe quantity, exact, then rounds half-up to 3 decimals", () => {
    expect(scaleQuantity(D("2"), D("10"), D("1")).toString()).toBe("20");
    expect(scaleQuantity(D("3"), D("5"), D("2")).toString()).toBe("7.5");
    expect(scaleQuantity(D("1"), D("1"), D("3")).toString()).toBe("0.333");
    expect(scaleQuantity(D("2"), D("1"), D("3")).toString()).toBe("0.667");
    expect(scaleQuantity(D("0.0005"), D("1"), D("1")).toString()).toBe("0.001"); // half goes up
  });
  it("can round to 0 for a tiny order", () => {
    expect(scaleQuantity(D("0.001"), D("1"), D("10")).isZero()).toBe(true);
  });
});

describe("findLoop", () => {
  const graph = new Map([
    ["B", ["C"]],
    ["C", ["D"]],
  ]);
  it("finds an ingredient that is made, through a chain, from the output", () => {
    expect(findLoop("D", ["B"], graph)).toBe("B");
    expect(findLoop("C", ["B", "X"], graph)).toBe("B");
  });
  it("is null when there is no loop", () => {
    expect(findLoop("A", ["B", "C"], graph)).toBeNull();
    expect(findLoop("B", ["D"], graph)).toBeNull();
  });
  it("catches a self loop in the data without hanging", () => {
    expect(findLoop("A", ["Z"], new Map([["Z", ["Z", "Y"]]]))).toBeNull();
    expect(findLoop("A", ["A"], new Map())).toBe("A");
  });
  it("walks a long chain", () => {
    const long = new Map<string, string[]>();
    for (let i = 0; i < 5000; i++) long.set(`n${i}`, [`n${i + 1}`]);
    expect(findLoop("n5000", ["n0"], long)).toBe("n0");
    expect(findLoop("other", ["n0"], long)).toBeNull();
  });
});

describe("keys", () => {
  it("builds the request and stock keys", () => {
    expect(keys.newRecipe(requestId)).toBe(`RECIPE_NEW:${requestId}`);
    expect(keys.newOrder(requestId)).toBe(`PRODUCTION_NEW:${requestId}`);
    expect(keys.stock("o1", 2)).toBe("PRODUCTION:o1:2");
    expect(keys.stockBack("o1", 2)).toBe("PRODUCTION_CANCEL:o1:2");
  });
});

describe("inputs", () => {
  const recipe = { requestId, outputItemId: "i1", outputQuantity: "1", lines: [{ itemId: "i2", quantity: "2.5" }] };
  it("accepts a recipe", () => {
    expect(createRecipeInput.safeParse(recipe).success).toBe(true);
  });
  it("refuses zero, negative, over-precise and non-numeric quantities", () => {
    for (const q of ["0", "-1", "1.0001", "abc", "", "1e3"]) {
      expect(createRecipeInput.safeParse({ ...recipe, lines: [{ itemId: "i2", quantity: q }] }).success, q).toBe(false);
      expect(createRecipeInput.safeParse({ ...recipe, outputQuantity: q }).success, q).toBe(false);
    }
  });
  it("needs a UUID request id, an item and ingredients as an array", () => {
    expect(createRecipeInput.safeParse({ ...recipe, requestId: "x" }).success).toBe(false);
    expect(createRecipeInput.safeParse({ ...recipe, outputItemId: " " }).success).toBe(false);
    expect(createRecipeInput.safeParse({ ...recipe, lines: undefined }).success).toBe(false);
    expect(createRecipeInput.safeParse({ ...recipe, notes: "x".repeat(501) }).success).toBe(false);
  });
  it("updates need a version", () => {
    expect(updateRecipeInput.safeParse({ id: "r1", outputQuantity: "1", lines: [] }).success).toBe(false);
    expect(updateRecipeInput.safeParse({ id: "r1", version: 1, outputQuantity: "1", lines: [] }).success).toBe(true);
  });
  it("orders: quantity above 0; dryRun defaults to false", () => {
    expect(createOrderInput.parse({ requestId, outputItemId: "i1", quantity: "5" }).dryRun).toBe(false);
    expect(createOrderInput.safeParse({ requestId, outputItemId: "i1", quantity: "0" }).success).toBe(false);
    expect(completeInput.parse({ id: "o1", version: 1 }).dryRun).toBe(false);
  });
  it("cancel needs a reason of 3 to 200 characters", () => {
    expect(cancelInput.safeParse({ id: "o1", version: 2, reason: "no" }).success).toBe(false);
    expect(cancelInput.safeParse({ id: "o1", version: 2, reason: "x".repeat(201) }).success).toBe(false);
    expect(cancelInput.safeParse({ id: "o1", version: 2, reason: "wrong batch" }).success).toBe(true);
  });
});
