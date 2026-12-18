import { expect, test } from "@playwright/test";
import { createItem, onHandRow, signIn, tag } from "./helpers";

// Check: rows typed on Opening stock that are then searched away from the screen.
// Expected: both quantities are saved. If only the on-screen one is saved, the first is dropped.
test.setTimeout(300_000);

test("opening stock typed on one search is not dropped when saving another", async ({ page }) => {
  const t = tag();
  const x = `QA Off X ${t}`;
  const y = `QA Off Y ${t}`;
  await signIn(page, "OWNER");
  await createItem(page, { name: x, sku: `QA-OFFX-${t}`, type: "Raw material", unit: "Piece", gst: "18" });
  await createItem(page, { name: y, sku: `QA-OFFY-${t}`, type: "Raw material", unit: "Piece", gst: "18" });

  await page.goto("/stock/opening");
  const search = page.getByRole("searchbox", { name: "Search name or SKU" });
  await search.fill(x);
  await page.getByLabel(`Quantity of ${x}`, { exact: true }).fill("7");
  await page.getByLabel(`Cost per unit of ${x}`, { exact: true }).fill("5");

  // Search Y: X is now off screen, its typed quantity is still in the form.
  await search.fill(y);
  await expect(page.getByLabel(`Quantity of ${y}`, { exact: true })).toBeVisible();
  await page.getByLabel(`Quantity of ${y}`, { exact: true }).fill("3");
  await page.getByLabel(`Cost per unit of ${y}`, { exact: true }).fill("4");

  await page.getByRole("button", { name: "Save opening stock", exact: true }).click();
  const toast = page.getByText(/Opening stock saved/);
  await expect(toast).toBeVisible();
  console.log("TOAST:", await toast.innerText());

  // The name and SKU contain digits, so read the first "N Piece" (on hand) in each row.
  const onHand = async (name: string) => {
    const row = await onHandRow(page, name);
    return Number(/(-?[\d.]+) Piece/.exec(row.slice(name.length))?.[1]);
  };
  const xOnHand = await onHand(x);
  const yOnHand = await onHand(y);
  console.log("X ON HAND:", xOnHand, "Y ON HAND:", yOnHand);
  if (xOnHand !== 7) {
    await page.screenshot({ path: "C:/Users/harsh/OpenBot/Shared/t08-tests/opening-stock-offscreen-row-dropped.png", fullPage: true });
  }
  expect(xOnHand, "X typed before the search change must be saved").toBe(7);
  expect(yOnHand).toBe(3);
});
