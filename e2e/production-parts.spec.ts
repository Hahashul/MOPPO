import { expect, test } from "@playwright/test";
import { createItem, createRecipe, onHandRow, openingStock, pickSearch, signIn, tag } from "./helpers";

// Part production: runs with rejects, a shortage, cancelling the last run and closing short.
test.setTimeout(300_000);

test("an order is made in parts, a run is cancelled and the order closed", async ({ page }) => {
  const t = tag();
  const part = `QA Run Part ${t}`;
  const out = `QA Run Out ${t}`;
  await signIn(page, "OWNER");
  await createItem(page, { name: part, sku: `QA-RP-${t}`, type: "Raw material", unit: "Piece", gst: "18" });
  await createItem(page, { name: out, sku: `QA-RO-${t}`, type: "Sub-assembly", unit: "Piece", gst: "18" });
  await openingStock(page, [{ name: part, qty: "100", cost: "10" }]);
  await createRecipe(page, out, [{ name: part, qty: "1" }]);

  // A new order says what is short and can still be created.
  await page.goto("/production/orders/new");
  await pickSearch(page, page.locator("#outputItemId"), out, out);
  await page.locator("#quantity").fill("130");
  await expect(page.getByText("Short by 30")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("1 part is short. You can still create the order.")).toBeVisible();
  await page.locator("#quantity").fill("100");
  await expect(page.getByText("Short by 30")).toBeHidden({ timeout: 20_000 });
  await page.getByRole("button", { name: "Create order", exact: true }).click();
  await expect(page).toHaveURL(/\/production\/orders\/(?!new$)[a-z0-9]+$/);
  const url = page.url();

  const dialog = page.getByRole("dialog");
  const some = page.getByRole("button", { name: "Finish some", exact: true });
  const saveRun = dialog.getByRole("button", { name: "Save run", exact: true });

  // Run 1: 40 good.
  await some.click();
  await expect(page.locator("#run-good")).toBeFocused();
  await page.locator("#run-good").fill("40");
  await expect(dialog.getByText("After this: 40 of 100 made, 0 rejected")).toBeVisible({ timeout: 20_000 });
  await page.locator("#run-good").press("Enter");
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(page.getByText("40 of 100 made", { exact: true })).toBeVisible();
  await expect(page.getByText("Part done", { exact: true }).first()).toBeVisible();

  // Run 2: one part too many is refused, then 57 good and 3 rejected.
  await some.click();
  await page.locator("#run-good").fill("57");
  await page.locator("#run-rejected").fill("4");
  await expect(dialog.getByRole("alert")).toContainText("short by 1", { timeout: 20_000 });
  await expect(saveRun).toBeDisabled();
  await page.locator("#run-rejected").fill("3");
  await expect(dialog.getByText("After this: 97 of 100 made, 3 rejected")).toBeVisible({ timeout: 20_000 });
  await saveRun.click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(page.getByText("97 of 100 made, 3 rejected", { exact: true })).toBeVisible();
  // No parts left for the last 3.
  await expect(page.getByRole("button", { name: "Finish the rest", exact: true })).toBeDisabled();
  await page.screenshot({ path: `${process.env.E2E_SHOTS ?? "test-results"}/order-part-done.png`, fullPage: true });

  await page.goto("/production/orders?status=PART_DONE");
  await expect(page.getByRole("row").filter({ hasText: out })).toContainText("97 of 100 Piece");

  // Cancel run 2: its parts come back, its pieces leave.
  await page.goto(url);
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Cancel last run", exact: true }).click();
  await expect(dialog.getByText("Cancel run 2?")).toBeVisible();
  await page.locator("#cancel-reason").fill("E2E wrong count");
  await dialog.getByRole("button", { name: "Cancel run", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(page.getByText("Run 2 cancelled: E2E wrong count")).toBeVisible();
  expect(await onHandRow(page, part)).toContain("60");
  expect(await onHandRow(page, out)).toContain("40");

  // Close short.
  await page.goto(url);
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Close order", exact: true }).click();
  await page.locator("#close-reason").fill("E2E enough made");
  await dialog.getByRole("button", { name: "Close order", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(page.getByText(/Closed at 40 of 100 on .* Reason: E2E enough made\./)).toBeVisible();
  await expect(some).toBeHidden();
  await page.screenshot({ path: `${process.env.E2E_SHOTS ?? "test-results"}/order-closed.png`, fullPage: true });

  await page.goto("/reports/production");
  await expect(page.getByRole("columnheader", { name: "Rejected", exact: true })).toBeVisible();
});
