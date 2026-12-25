import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { createItem, onHandRow, pickSearch, signIn, tag } from "./helpers";

// Batch 14: a job work challan moves no stock, takes part returns and keeps an e-way bill number.
test.setTimeout(300_000);

const dialog = (page: Page) => page.getByRole("alertdialog").or(page.getByRole("dialog"));

test("challan: job work, e-way bill, part return, print with and without prices", async ({ page }) => {
  await signIn(page, "OWNER");
  const id = tag();
  const item = `QA Challan ${id}`;
  await createItem(page, { name: item, sku: item.toUpperCase().replace(/ /g, "-"), type: "Raw material", unit: "Piece", gst: "18", price: "100" });

  const before = await onHandRow(page, item);

  await page.goto("/challans/new");
  await pickSearch(page, page.locator("#contactId:visible"), "QA Supplier", "QA Supplier");
  await page.locator("#purpose").click();
  await page.getByRole("option", { name: "Job work", exact: true }).click();
  const state = page.locator("#buyerStateCode");
  await state.click();
  await state.fill("Maharashtra");
  await page.getByRole("option", { name: /^Maharashtra/ }).click();
  await page.locator("#vehicle").fill("MH 01 AB 1234");
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("10");
  await page.getByLabel("Line 1 price", { exact: true }).fill("20000");
  await expect(page.getByText("E-way bill may be needed.")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Save challan", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^DC\// })).toBeVisible({ timeout: 30_000 });
  const challan = page.url();

  await page.locator("#ewayBillNo").fill("1234567890123");
  await page.getByRole("button", { name: "Save e-way bill", exact: true }).click();
  await expect(page.getByText("An e-way bill number is 12 or 14 digits.")).toBeVisible({ timeout: 20_000 });
  await page.locator("#ewayBillNo").fill("1234 5678 9012");
  await page.getByRole("button", { name: "Save e-way bill", exact: true }).click();
  await expect(page.locator("#ewayBillNo")).toHaveValue("123456789012", { timeout: 20_000 });

  await page.getByRole("button", { name: "Record return", exact: true }).click();
  await dialog(page).locator("#back-1").fill("4");
  await dialog(page).getByRole("button", { name: "Save return", exact: true }).click();
  await expect(dialog(page)).toBeHidden({ timeout: 30_000 });
  const row = page.getByRole("row").filter({ hasText: item });
  await expect(row.getByRole("cell").nth(3)).toHaveText("4", { timeout: 20_000 });
  await expect(page.getByText("Still counted in your stock", { exact: false })).toBeVisible();

  const shots = process.env.E2E_SHOTS;
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/challan-view.png`, fullPage: true });
  }

  await page.goto(`${challan}/print`);
  await expect(page.getByText("Delivery challan", { exact: true }).locator("visible=true").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("checkbox", { name: "Duplicate for transporter" }).click();
  await page.getByRole("checkbox", { name: "Triplicate for consigner" }).click();
  await expect(page.getByRole("article")).toHaveCount(3);
  await page.getByRole("button", { name: "Hide prices", exact: true }).or(page.getByRole("link", { name: "Hide prices", exact: true })).click();
  await expect(page).toHaveURL(/prices=0/, { timeout: 20_000 });
  await expect(page.getByText("Amount in words", { exact: false })).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/challan-print.png`, fullPage: true });

  // Nothing left the books: a challan moves no stock.
  expect(await onHandRow(page, item)).toBe(before);
});
