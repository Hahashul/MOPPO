import { expect, test, type Page } from "@playwright/test";
import { createItem, onHandRow, pickSearch, signIn, tag } from "./helpers";

// Supplier returns, in the browser. Own item, so stock starts at 0.
// E2E_SHOTS=<folder> also saves light and dark screenshots.
test.setTimeout(240_000);

const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
const see = (page: Page, text: string | RegExp) => page.getByText(text).locator("visible=true").first();
const stockOf = async (page: Page, item: string) => (await onHandRow(page, item)).match(/(\d+(?:\.\d+)?)\s*Piece/)?.[1];
const heading = async (page: Page) => (await page.getByRole("heading", { level: 1 }).innerText()).trim();

async function shots(page: Page, name: string) {
  const dir = process.env.E2E_SHOTS;
  if (!dir) return;
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: `${dir}/${name}-${colorScheme}.png`, fullPage: true });
  }
}

test("receive short, send some back, record the supplier's credit note, cancel the return", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = `QA Ret ${tag()}`;
  await createItem(page, { name: item, sku: item.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price: "150" });

  await page.goto("/purchases/new");
  await pickSearch(page, page.locator("#supplierId"), "QA Supplier", "QA Supplier");
  await page.locator("#billNo").fill(`RET-${tag()}`);
  await page.locator("#billDate").fill("2026-12-18");
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("100");
  await page.getByLabel("Line 1 rate", { exact: true }).fill("100");
  await page.getByLabel("Line 1 GST %", { exact: true }).fill("18");
  await page.getByRole("button", { name: "Receive", exact: true }).click();

  // 4 of 100 didn't come.
  const received = dialog(page).getByLabel(`Received, ${item}`);
  await expect(received).toHaveValue("100", { timeout: 20_000 });
  await received.fill("101");
  await expect(see(page, /only 100 on the bill/)).toBeVisible({ timeout: 15_000 });
  await received.fill("96");
  await expect(see(page, "4 short")).toBeVisible();
  await expect(see(page, /4 Piece short\. A supplier return of ₹472\.00 will be made\. You will owe ₹11,328\.00\./)).toBeVisible({ timeout: 15_000 });
  await shots(page, "receive-short");
  await dialog(page).getByRole("button", { name: "Receive bill", exact: true }).click();
  await expect(see(page, /Bill received\. SR\/.* made for the short goods\./)).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/purchases\/(?!new)[a-z0-9]+$/, { timeout: 30_000 });
  const billUrl = new URL(page.url()).pathname;
  await expect(see(page, "96 received")).toBeVisible({ timeout: 20_000 });
  const short = (await page.getByRole("link", { name: /^SR\// }).first().innerText()).trim();
  await expect(see(page, `This bill has ${short}, so it can't be cancelled. Cancel the return first.`)).toBeVisible();

  // Send 10 back.
  await page.getByRole("button", { name: "Return to supplier", exact: true }).click();
  await expect(page).toHaveURL(/\/return$/);
  const send = page.getByLabel(`Send back, ${item}`);
  await send.fill("97");
  await expect(see(page, "Only 96 left on this bill.")).toBeVisible({ timeout: 15_000 });
  await send.fill("10");
  await expect(see(page, "₹11,328.00 → ₹10,148.00")).toBeVisible({ timeout: 15_000 });
  await page.locator("#reason").fill("Bent in transit");
  await shots(page, "supplier-return-form");
  await page.getByRole("button", { name: "Save return", exact: true }).click();
  await expect(page).toHaveURL(/\/supplier-returns\/[^/]+$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^SR\//, { timeout: 20_000 });
  const number = await heading(page);
  const url = new URL(page.url()).pathname;
  await expect(see(page, "Waiting for the supplier's credit note. This GST isn't in your GST summary yet.")).toBeVisible();
  await expect(see(page, "Sent back")).toBeVisible();
  await shots(page, "supplier-return-view");

  await page.goto("/supplier-returns?waiting=1");
  await expect(page.getByRole("row").filter({ hasText: number })).toContainText("Waiting");
  await shots(page, "supplier-returns-list");

  await page.goto(url);
  await page.getByRole("button", { name: "Add supplier credit note", exact: true }).click();
  await dialog(page).locator("#supplierNoteNo").fill("THEIR-CN-7");
  await dialog(page).locator("#supplierNoteDate").fill("2026-12-20");
  await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(see(page, /THEIR-CN-7 ·/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Waiting for the supplier's credit note/)).toHaveCount(0);

  await page.goto(`${url}/print`);
  await expect(see(page, "Please send your credit note for these goods.")).toBeVisible();
  await shots(page, "supplier-return-print");

  expect(await stockOf(page, item)).toBe("86");
  await page.getByRole("link", { name: item }).first().click();
  await expect(page.getByRole("link", { name: `Returned to supplier ${number}` })).toHaveAttribute("href", url);

  await page.goto(billUrl);
  await expect(see(page, "10 returned")).toBeVisible();
  await shots(page, "bill-with-returns");

  await page.goto(url);
  await page.getByRole("button", { name: "Cancel return", exact: true }).click();
  await dialog(page).locator("#cancel-reason").fill("Made by mistake");
  const confirm = dialog(page).getByRole("button", { name: "Cancel return", exact: true });
  await expect(confirm).toBeEnabled({ timeout: 15_000 });
  await confirm.click();
  await expect(see(page, `${number} cancelled.`)).toBeVisible({ timeout: 20_000 });
  expect(await stockOf(page, item)).toBe("96");

  await signIn(page, "STAFF");
  await page.goto(`${billUrl}/return`);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/supplier-returns");
  await expect(page).toHaveURL(/\/dashboard$/);
});
