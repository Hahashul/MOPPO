import { expect, test } from "@playwright/test";
import { createAndCompleteOrder, createItem, createRecipe, openingStock, pickSearch, signIn, tag } from "./helpers";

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

test("STAFF cannot change the state on an issued invoice or open Company settings", async ({ page }) => {
  const t = tag();
  const item = `QA Role Sale ${t}`;
  await signIn(page, "OWNER");
  await createItem(page, { name: item, sku: `QA-RS-${t}`, type: "Trading item", unit: "Piece", gst: "18", price: "100" });
  await openingStock(page, [{ name: item, qty: "5", cost: "3" }]);
  await page.goto("/sales/new");
  await page.getByRole("button", { name: "Walk-in customer", exact: true }).click();
  await expect(page.locator("#contactId:visible")).toHaveValue(/.+/, { timeout: 20_000 });
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("1");
  await expect(page.getByText("118.00").locator("visible=true").first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  const url = page.url();
  await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: "Issue invoice", exact: true }).click();
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeVisible({ timeout: 30_000 });

  await signIn(page, "STAFF");
  await page.goto(`${url}/edit`);
  await expect(page.locator("#buyerStateCode")).toBeDisabled();
  await page.goto("/settings/company");
  await expect(page).toHaveURL(/\/dashboard$/);
});
