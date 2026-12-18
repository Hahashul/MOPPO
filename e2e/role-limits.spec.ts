import { expect, test } from "@playwright/test";
import { createAndCompleteOrder, createItem, createRecipe, openingStock, signIn, tag } from "./helpers";

// Flow 5: a STAFF user cannot archive a recipe or cancel a completed order.
test.setTimeout(180_000);

test("STAFF cannot archive a recipe or cancel a completed order", async ({ page }) => {
  const t = tag();
  const part = `QA Role Part ${t}`;
  const out = `QA Role Out ${t}`;
  await signIn(page, "OWNER");
  await createItem(page, { name: part, sku: `QA-RP-${t}`, type: "Raw material", unit: "Piece", gst: "18" });
  await createItem(page, { name: out, sku: `QA-RO-${t}`, type: "Sub-assembly", unit: "Piece", gst: "18" });
  await openingStock(page, [{ name: part, qty: "20", cost: "3" }]);
  await createRecipe(page, out, [{ name: part, qty: "1" }]);
  const orderUrl = await createAndCompleteOrder(page, out, "2");

  await signIn(page, "STAFF");

  // The recipe row menu offers Edit but no Archive for STAFF.
  await page.goto("/production/recipes");
  await expect(page.getByText(out).first()).toBeVisible();
  await page.getByRole("button", { name: `Actions for the recipe for ${out}`, exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Edit", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Archive/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // The completed order is visible to STAFF, but Cancel order is not offered.
  await page.goto(orderUrl);
  await expect(page.getByText(/Completed as/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Complete order", exact: true })).toHaveCount(0);
  const more = page.getByRole("button", { name: "More actions", exact: true });
  if ((await more.count()) > 0) {
    await more.click();
    await expect(page.getByRole("menuitem", { name: "Cancel order", exact: true })).toHaveCount(0);
  }
});
