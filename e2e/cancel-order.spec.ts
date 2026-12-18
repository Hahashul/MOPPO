import { expect, test } from "@playwright/test";
import { createAndCompleteOrder, createItem, createRecipe, onHandRow, openingStock, signIn, tag } from "./helpers";

// Flow 4: cancelling a completed order puts the parts back and takes the output out.
test.setTimeout(180_000);

test("cancelling a completed order restores stock", async ({ page }) => {
  const t = tag();
  const part = `QA Part ${t}`;
  const out = `QA Cancel Out ${t}`;
  await signIn(page, "OWNER");
  await createItem(page, { name: part, sku: `QA-CP-${t}`, type: "Raw material", unit: "Piece", gst: "18" });
  await createItem(page, { name: out, sku: `QA-CO-${t}`, type: "Sub-assembly", unit: "Piece", gst: "18" });
  await openingStock(page, [{ name: part, qty: "50", cost: "4" }]);
  await createRecipe(page, out, [{ name: part, qty: "3" }]);

  const orderUrl = await createAndCompleteOrder(page, out, "5");
  expect(await onHandRow(page, part)).toContain("35");
  expect(await onHandRow(page, out)).toContain("5");

  await page.goto(orderUrl);
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Cancel order", exact: true }).click();
  await page.locator("#cancel-reason").fill("E2E cancel check");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel order", exact: true }).click();
  await expect(page.getByText("Cancelled", { exact: true }).first()).toBeVisible();

  expect(await onHandRow(page, part)).toContain("50");
  expect(await onHandRow(page, out)).toContain("0");
});
