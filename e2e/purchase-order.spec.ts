import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { createItem, pickSearch, signIn, tag } from "./helpers";

// Batch 13: order 100, bill 60, then 40; cancel the second bill and the 40 is left again.
test.setTimeout(300_000);

const dialog = (page: Page) => page.getByRole("alertdialog").or(page.getByRole("dialog"));

// Make bill from the order, type the supplier's number, set the quantity and receive.
async function bill(page: Page, order: string, billNo: string, quantity: string) {
  await page.goto(order);
  await page.getByRole("button", { name: "Make bill", exact: true }).click();
  await expect(page).toHaveURL(/\/purchases\/[a-z0-9]+\/edit$/, { timeout: 30_000 });
  await page.locator("#billNo").fill(billNo);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill(quantity);
  await page.getByRole("button", { name: "Receive", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Receive bill", exact: true }).click();
  await expect(page).toHaveURL(/\/purchases\/[a-z0-9]+$/, { timeout: 30_000 });
}

const row = (page: Page, item: string) => page.getByRole("row").filter({ hasText: item });

test("purchase order: two part bills, a cancelled bill gives the quantity back", async ({ page }) => {
  await signIn(page, "OWNER");
  const id = tag();
  const item = `QA Order ${id}`;
  await createItem(page, { name: item, sku: item.toUpperCase().replace(/ /g, "-"), type: "Raw material", unit: "Piece", gst: "18", price: "100" });

  await page.goto("/purchase-orders/new");
  await pickSearch(page, page.locator("#supplierId:visible"), "QA Supplier", "QA Supplier");
  await page.locator("#expectedDate").fill("2027-01-10");
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("100");
  await page.getByLabel("Line 1 rate", { exact: true }).fill("10");
  await expect(page.getByText("1,180.00").locator("visible=true").first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Save order", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^PO\// })).toBeVisible({ timeout: 30_000 });
  const number = await page.getByRole("heading", { name: /^PO\// }).innerText();
  const order = page.url();

  await page.getByRole("button", { name: "Mark sent", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mark sent", exact: true })).toBeHidden({ timeout: 20_000 });

  const shots = process.env.E2E_SHOTS;
  await page.goto(`${order}/print`);
  await expect(page.getByText("Purchase order", { exact: true }).locator("visible=true").first()).toBeVisible({ timeout: 30_000 });
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/order-print.png`, fullPage: true });
  }

  await bill(page, order, `A-${id}`, "60");
  await page.goto(order);
  await expect(row(page, item).getByRole("cell").nth(3)).toHaveText("60", { timeout: 20_000 });
  await expect(row(page, item).getByRole("cell").nth(4)).toHaveText("40");

  await page.getByRole("link", { name: item }).click();
  await expect(page.getByText("On order")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("40 Piece").first()).toBeVisible();

  await bill(page, order, `B-${id}`, "40");
  await page.getByRole("button", { name: "Cancel bill", exact: true }).click();
  await dialog(page).locator("textarea, input[type=text]").first().fill("Wrong goods");
  await dialog(page).getByRole("button", { name: "Cancel bill", exact: true }).click();
  await expect(dialog(page)).toBeHidden({ timeout: 30_000 });

  await page.goto(order);
  await expect(row(page, item).getByRole("cell").nth(3)).toHaveText("60", { timeout: 20_000 });
  await expect(row(page, item).getByRole("cell").nth(4)).toHaveText("40");
  await expect(page.getByRole("button", { name: "Make bill", exact: true })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/order-view.png`, fullPage: true });

  await page.goto(`/purchase-orders?q=${encodeURIComponent(number)}`);
  await expect(page.getByText("1 order", { exact: true })).toBeVisible({ timeout: 20_000 });
});
