import { expect, test, type Page } from "@playwright/test";
import { createItem, openingStock, pickSearch, signIn, tag } from "./helpers";

// T11 report charts: one chart above each listed report's table, drill to the register, empty state, dark mode (desktop).
test.setTimeout(300_000);

const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
const CUSTOMER = "QA Chart Cust";
const SUPPLIER = "QA Chart Sup";
const chart = (page: Page, label: RegExp) => page.getByRole("img", { name: label });
// The page must not scroll sideways once the charts have measured (checked after layout settles).
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function invoice(page: Page, item: string) {
  await page.goto("/sales/new");
  await pickSearch(page, page.locator("#contactId:visible"), CUSTOMER, CUSTOMER);
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("300"); // big enough to stay in the top 5 customers
  await expect(page.getByText("Total", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/[a-z0-9]+$/, { timeout: 20_000 });
  await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Issue invoice", exact: true }).click();
  await expect(page.getByText(/Invoice .* issued\./)).toBeVisible({ timeout: 20_000 });
}

async function bill(page: Page, item: string) {
  await page.goto("/purchases/new");
  await pickSearch(page, page.locator("#supplierId"), SUPPLIER, SUPPLIER);
  await page.locator("#billNo").fill(`CHT-${tag()}`);
  await page.locator("#billDate").fill("2026-12-18");
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("3");
  await page.getByLabel("Line 1 rate", { exact: true }).fill("100");
  await page.getByLabel("Line 1 GST %", { exact: true }).fill("18");
  await expect(page.getByText("CGST", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Receive", exact: true }).click();
  await dialog(page).getByRole("button", { name: "No, add to stock", exact: true }).click(); // the item has opening stock
  await dialog(page).getByRole("button", { name: "Receive bill", exact: true }).click();
  await expect(page).toHaveURL(/\/purchases\/[a-z0-9]+$/, { timeout: 20_000 });
}

test("owner: sales chart drills to the register, movement chart waits for an item", async ({ page }) => {
  const item = `QA Cht ${tag()}`;
  await signIn(page, "OWNER");
  await createItem(page, { name: item, sku: item.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price: "100", reorder: "600" });
  await openingStock(page, [{ name: item, qty: "500", cost: "40" }]);
  await invoice(page, item);
  await bill(page, item);

  // 1. The sales chart sits above the table and names its peak month in its headline.
  await page.goto("/reports/sales-register");
  await expect(chart(page, /^Sales by month, /)).toBeVisible({ timeout: 20_000 });
  await expect(chart(page, /highest /)).toHaveCount(1);
  // The top customers chart has a bar per customer that opens the register filtered to them.
  const bar = page.locator('[role="link"][aria-label="' + CUSTOMER + '"]');
  await expect(bar).toBeVisible();
  await bar.click();
  await expect(page).toHaveURL(/contact=[a-z0-9]+/);
  await expect(page.getByText(CUSTOMER, { exact: false }).first()).toBeVisible();

  // 2. The movement chart says to pick an item, then draws what was in hand.
  await page.goto("/reports/stock?tab=movement");
  await expect(page.getByText("Pick one item to see its movement over time.")).toBeVisible();
  await expect(chart(page, /^Stock in hand at month end/)).toHaveCount(0);
  await pickSearch(page, page.getByLabel("Item", { exact: true }), item, item);
  await expect(chart(page, /^Stock in hand at month end/)).toBeVisible({ timeout: 20_000 });
});

test("dark: the sales chart draws and the page does not scroll sideways on desktop", async ({ page }) => {
  const item = `QA Cht ${tag()}`;
  await signIn(page, "OWNER");
  await createItem(page, { name: item, sku: item.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price: "100", reorder: "600" });
  await openingStock(page, [{ name: item, qty: "500", cost: "40" }]);
  await invoice(page, item);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/reports/sales-register");
  await expect(chart(page, /^Sales by month, /)).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => noSideways(page)).toBe(true);
});
