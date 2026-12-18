import { expect, test } from "@playwright/test";
import { createAndCompleteOrder, createItem, createRecipe, onHandRow, openingStock, signIn, tag } from "./helpers";

// Flow 3: recipe plus a completed order. Parts go down, the finished item goes up.
test.setTimeout(180_000);

test("a completed order takes the parts down and puts the output up", async ({ page }) => {
  const t = tag();
  const partA = `QA Part A ${t}`;
  const partB = `QA Part B ${t}`;
  const out = `QA Output ${t}`;
  await signIn(page, "OWNER");
  await createItem(page, { name: partA, sku: `QA-PA-${t}`, type: "Raw material", unit: "Piece", gst: "18" });
  await createItem(page, { name: partB, sku: `QA-PB-${t}`, type: "Raw material", unit: "Piece", gst: "18" });
  await createItem(page, { name: out, sku: `QA-OUT-${t}`, type: "Sub-assembly", unit: "Piece", gst: "18" });
  await openingStock(page, [
    { name: partA, qty: "100", cost: "5" },
    { name: partB, qty: "100", cost: "5" },
  ]);
  await createRecipe(page, out, [
    { name: partA, qty: "2" },
    { name: partB, qty: "1" },
  ]);

  await createAndCompleteOrder(page, out, "10");

  // 10 outputs need 20 of A and 10 of B.
  expect(await onHandRow(page, partA)).toContain("80");
  expect(await onHandRow(page, partB)).toContain("90");
  expect(await onHandRow(page, out)).toContain("10");
});
