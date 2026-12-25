import { expect, test, type Page } from "@playwright/test";
import { createItem, onHandRow, openingStock, pickSearch, signIn, tag } from "./helpers";

// Batch 5: an old bill that is already in the opening stock, save and receive, and old balances.
test.setTimeout(240_000);

const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
const shots = async (page: Page, name: string) => {
  if (!process.env.E2E_SHOTS) return;
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-${theme}.png`, fullPage: true });
  }
  await page.emulateMedia({ colorScheme: "light" });
};

async function newBill(page: Page, item: string, billNo: string) {
  await page.goto("/purchases/new");
  await pickSearch(page, page.locator("#supplierId"), "QA Supplier", "QA Supplier");
  await page.locator("#billNo").fill(billNo);
  await page.locator("#billDate").fill("2026-12-18");
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("10");
  await page.getByLabel("Line 1 rate", { exact: true }).fill("100");
  await page.getByLabel("Line 1 GST %", { exact: true }).fill("18");
  await page.getByRole("button", { name: "Receive", exact: true }).click();
}

test("an old bill already in opening stock is received without changing stock", async ({ page }) => {
  await signIn(page, "OWNER");
  const t = tag();
  const item = `QA Old ${t}`;
  await createItem(page, { name: item, sku: `QA-OLD-${t}`, type: "Raw material", unit: "Piece", gst: "18" });
  await openingStock(page, [{ name: item, qty: "50", cost: "40" }]);

  await newBill(page, item, `OLD-${t}`);
  const receive = dialog(page).getByRole("button", { name: "Receive bill", exact: true });
  await expect(dialog(page).getByText(`Is ${item} already in your opening stock`)).toBeVisible({ timeout: 20_000 });
  await expect(receive).toBeDisabled();
  await dialog(page).getByRole("button", { name: "Yes, already counted", exact: true }).click();
  await expect(receive).toBeEnabled({ timeout: 20_000 });
  await shots(page, "receive-question");
  await receive.click();
  await expect(page).toHaveURL(/\/purchases\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  await expect(page.getByText("In opening stock")).toBeVisible({ timeout: 20_000 });
  expect(await onHandRow(page, item)).toContain("50 Piece");

  // The same bill number again is refused, and no draft is left behind.
  await newBill(page, item, `OLD-${t}`);
  await expect(page.getByText(/already/i).locator("visible=true").first()).toBeVisible({ timeout: 20_000 });
  await page.goto(`/purchases?q=${encodeURIComponent(`OLD-${t}`)}`);
  await expect(page.getByText("1 bill", { exact: true })).toBeVisible();
});

test("old balances are added, edited, part paid and cancelled", async ({ page }) => {
  await signIn(page, "OWNER");
  const t = tag();
  const name = `QA Old Cust ${t}`;
  await page.goto("/contacts/new?type=CUSTOMER");
  await page.locator("#name").fill(name);
  await page.getByRole("button", { name: /^(Add|Save) contact$/ }).click();
  await expect(page).toHaveURL(/\/contacts\/(?!new$)[a-z0-9]+$/, { timeout: 20_000 });
  const contactUrl = page.url();

  await page.getByRole("button", { name: "Add old balances" }).or(page.getByRole("link", { name: "Add old balances" })).click();
  await page.getByLabel("Bill no.").fill(`A-${t}`);
  await page.getByLabel("Bill date", { exact: true }).fill("2026-09-01");
  await page.getByLabel("Amount still owed (₹)").fill("500");
  await page.getByRole("button", { name: "Add row" }).click();
  await pickSearch(page, page.getByLabel("Customer").nth(1), name, name);
  await page.getByLabel("Bill no.").nth(1).fill(`B-${t}`);
  await page.getByLabel("Bill date", { exact: true }).nth(1).fill("2026-09-02");
  await page.getByLabel("Amount still owed (₹)").nth(1).fill("250");
  await shots(page, "old-balance-entry");
  await page.getByRole("button", { name: "Save old balances", exact: true }).click();
  await expect(page).toHaveURL(contactUrl, { timeout: 30_000 });
  await expect(page.getByText(`Bill A-${t}`)).toBeVisible();

  await page.getByRole("button", { name: `Edit old balance A-${t}` }).click();
  await dialog(page).getByLabel("Amount (₹)").fill("600");
  await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("₹600.00 due")).toBeVisible({ timeout: 20_000 });

  await page.getByRole("button", { name: `Cancel old balance B-${t}` }).click();
  await dialog(page).getByLabel("Reason").fill("Entered twice");
  await dialog(page).getByRole("button", { name: "Cancel old balance", exact: true }).click();
  await expect(page.getByText("Cancelled: Entered twice")).toBeVisible({ timeout: 20_000 });
  await shots(page, "contact-old-balances");

  await page.getByRole("button", { name: "Record receipt" }).or(page.getByRole("link", { name: "Record receipt" })).click();
  await page.locator("#amount:visible").fill("100");
  await page.getByLabel(`Settle A-${t}`, { exact: true }).fill("100");
  const save = page.getByRole("button", { name: "Save receipt", exact: true });
  await expect(save).toBeEnabled({ timeout: 15_000 });
  await save.click();
  await expect(page).toHaveURL(/\/payments\/(?!new)[a-z0-9]+$/, { timeout: 20_000 });
  await page.getByRole("link", { name: `Old balance A-${t}` }).click();
  await expect(page.getByText("₹500.00 due")).toBeVisible({ timeout: 20_000 });
  // Money is on it now, so it can't be changed.
  await expect(page.getByRole("button", { name: `Edit old balance A-${t}` })).toHaveCount(0);

  await page.goto("/dashboard");
  // The owner's Overdue card counts old balances too.
  await expect(page.getByRole("link", { name: /^Overdue, .*old balance/ })).toBeVisible({ timeout: 20_000 });
});
