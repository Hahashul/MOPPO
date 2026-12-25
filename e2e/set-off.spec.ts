import { expect, test, type Page } from "@playwright/test";
import { createItem, openingStock, pickSearch, signIn, tag } from "./helpers";

// FIX_PLAN batch 8, screen side: credit limit, payment date, use credit, refund and set-off.
// E2E_SHOTS=<folder> also saves light and dark screenshots.
test.setTimeout(240_000);

const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
const see = (page: Page, text: string | RegExp) => page.getByText(text).locator("visible=true").first();

async function shots(page: Page, name: string) {
  const dir = process.env.E2E_SHOTS;
  if (!dir) return;
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: `${dir}/${name}-${colorScheme}.png` });
  }
}

/** A new item at 100 + 18% GST with 20 in stock, so one piece is 118.00. */
async function stocked(page: Page) {
  const name = `QA Set ${tag()}`;
  await createItem(page, { name, sku: name.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price: "100" });
  await openingStock(page, [{ name, qty: "20", cost: "40" }]);
  return name;
}

async function contact(page: Page, type: "CUSTOMER" | "BOTH", creditLimit = "") {
  const name = `QA Set Party ${tag()}`;
  await page.goto("/contacts/new");
  if (type === "BOTH") {
    await page.locator("#type").click();
    await page.getByRole("option", { name: "Customer & supplier" }).click();
  }
  await page.locator("#name").fill(name);
  await page.locator("#state").fill("Maharashtra");
  if (creditLimit) await page.locator("#creditLimit").fill(creditLimit);
  await page.getByRole("button", { name: /^(Add|Save) contact$/ }).click();
  await expect(page).toHaveURL(/\/contacts\/(?!new$)[a-z0-9]+$/, { timeout: 20_000 });
  return { name, url: new URL(page.url()).pathname };
}

async function draft(page: Page, customer: string, item: string) {
  await page.goto("/sales/new");
  await pickSearch(page, page.locator("#contactId:visible"), customer, customer);
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("1");
  await expect(see(page, "118.00")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  return new URL(page.url()).pathname;
}

async function issued(page: Page) {
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeVisible({ timeout: 30_000 });
  return (await page.getByRole("heading", { level: 1 }).innerText()).trim();
}

async function invoice(page: Page, customer: string, item: string) {
  const url = await draft(page, customer, item);
  await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Issue invoice", exact: true }).click();
  return { url, number: await issued(page) };
}

test("over the credit limit: an owner continues on issue and on edit; Paid now takes a date", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = await stocked(page);
  const c = await contact(page, "CUSTOMER", "50");
  await draft(page, c.name, item);
  await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
  await expect(dialog(page).getByText("₹68.00 over their credit limit")).toBeVisible();
  await dialog(page).getByRole("button", { name: "Issue invoice", exact: true }).click();
  await expect(dialog(page).getByText("Continue anyway if that is fine.")).toBeVisible({ timeout: 20_000 });
  await shots(page, "credit-limit-issue");
  await dialog(page).getByRole("button", { name: "Issue anyway", exact: true }).click();
  await issued(page);

  await page.getByRole("link", { name: "Edit invoice", exact: true }).or(page.getByRole("button", { name: "Edit invoice", exact: true })).click();
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("2");
  await page.locator("#reason").fill("One more piece");
  await expect(see(page, "over the credit limit")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Save anyway", exact: true }).click();
  await expect(see(page, /amended/)).toBeVisible({ timeout: 30_000 });

  // Paid now with a date.
  await draft(page, c.name, item);
  await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
  await dialog(page).getByRole("switch", { name: "Paid now" }).click();
  await expect(dialog(page).getByLabel("Payment date", { exact: true })).not.toHaveValue("");
  await dialog(page).getByRole("button", { name: "Issue and take payment", exact: true }).click();
  await expect(dialog(page).getByRole("button", { name: "Issue anyway" }).or(see(page, /issued and paid/))).toBeVisible({ timeout: 20_000 });
});

test("money on account is refunded; note credit is used on another invoice and taken off", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = await stocked(page);
  const c = await contact(page, "CUSTOMER");

  await page.goto(`/payments/new?direction=received&contact=${c.url.split("/").pop()}`);
  await page.locator("#amount:visible").fill("50");
  const save = page.getByRole("button", { name: "Save receipt", exact: true });
  await expect(save).toBeEnabled({ timeout: 15_000 });
  await save.click();
  await expect(page).toHaveURL(/\/payments\/(?!new)[a-z0-9]+$/, { timeout: 20_000 });
  const receipt = (await page.getByRole("heading", { level: 1 }).innerText()).trim();

  await page.goto(c.url);
  await page.getByRole("button", { name: `Refund ${receipt}` }).click();
  await expect(dialog(page).getByRole("button", { name: "Save refund", exact: true })).toBeEnabled({ timeout: 15_000 });
  await shots(page, "refund");
  await dialog(page).getByRole("button", { name: "Save refund", exact: true }).click();
  await expect(see(page, "Refund recorded.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: `Refund ${receipt}` })).toHaveCount(0);
  await page.getByRole("link", { name: receipt }).first().click();
  await page.getByRole("link", { name: /^Refund PMT\// }).click();
  await expect(see(page, "Refund of")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Cancel refund", exact: true })).toBeVisible();
  await shots(page, "refund-view");

  // A paid invoice returned in full leaves credit.
  const first = await invoice(page, c.name, item);
  await page.goto(`/payments/new?direction=received&contact=${c.url.split("/").pop()}&document=${first.url.split("/").pop()}`);
  await expect(save).toBeEnabled({ timeout: 15_000 });
  await save.click();
  await expect(page).toHaveURL(/\/payments\/(?!new)[a-z0-9]+$/, { timeout: 20_000 });
  await page.goto(first.url);
  await page.getByRole("button", { name: "Return or correct", exact: true }).click();
  await expect(page).toHaveURL(/\/return$/);
  await page.getByLabel(`Good, ${item}`).fill("1");
  await page.locator("#reason").fill("Came back");
  const credit = page.getByRole("button", { name: "Save credit note", exact: true });
  await expect(credit).toBeEnabled({ timeout: 15_000 });
  await credit.click();
  await expect(page).toHaveURL(/\/notes\/[^/]+$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^CN\//, { timeout: 20_000 });
  const note = (await page.getByRole("heading", { level: 1 }).innerText()).trim();
  const noteUrl = new URL(page.url()).pathname;

  const second = await invoice(page, c.name, item);
  await page.goto(c.url);
  await page.getByRole("button", { name: `Use credit ${note}` }).click();
  await dialog(page).getByRole("button", { name: `Settle ${second.number} in full` }).click();
  await expect(dialog(page).getByRole("button", { name: "Save", exact: true })).toBeEnabled({ timeout: 15_000 });
  await shots(page, "use-credit");
  await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(see(page, "Credit used.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: `Use credit ${note}` })).toHaveCount(0);

  await page.goto(noteUrl);
  await page.getByRole("button", { name: `Take credit off ${second.number}` }).click();
  await dialog(page).getByLabel("Reason").fill("Wrong invoice");
  await dialog(page).getByRole("button", { name: "Take off", exact: true }).click();
  await expect(page.getByRole("button", { name: `Take credit off ${second.number}` })).toHaveCount(0, { timeout: 20_000 });
});

test("set off what a customer and supplier owes against what we owe them, then cancel it", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = await stocked(page);
  const c = await contact(page, "BOTH");
  const sale = await invoice(page, c.name, item);

  await page.goto("/purchases/new");
  await pickSearch(page, page.locator("#supplierId"), c.name, c.name);
  await page.locator("#billNo").fill(`SET-${tag()}`);
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("1");
  await page.getByLabel("Line 1 rate", { exact: true }).fill("100");
  await page.getByLabel("Line 1 GST %", { exact: true }).fill("18");
  await expect(see(page, "118.00")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Receive", exact: true }).click();
  const fresh = dialog(page).getByRole("button", { name: "No, add to stock", exact: true });
  const receive = dialog(page).getByRole("button", { name: "Receive bill", exact: true });
  // The item has opening stock of today, so the dialog asks.
  await fresh.click();
  await receive.click();
  await expect(page.getByRole("button", { name: "Cancel bill", exact: true })).toBeVisible({ timeout: 30_000 });
  const billNumber = (await page.getByRole("heading", { level: 1 }).innerText()).trim();

  await page.goto(c.url);
  await page.getByRole("button", { name: "Set off", exact: true }).click();
  await dialog(page).getByLabel("Amount (₹)").fill("118");
  await dialog(page).getByRole("button", { name: `Settle ${sale.number} in full` }).click();
  await dialog(page).getByRole("button", { name: `Settle ${billNumber} in full` }).click();
  await expect(dialog(page).getByRole("button", { name: "Save set-off", exact: true })).toBeEnabled({ timeout: 15_000 });
  await shots(page, "set-off");
  await dialog(page).getByRole("button", { name: "Save set-off", exact: true }).click();
  await expect(see(page, "Set off.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Set off", exact: true })).toHaveCount(0);

  await page.goto(sale.url);
  await page.getByRole("link", { name: /^RCT\// }).first().click();
  await expect(see(page, "Set off with")).toBeVisible({ timeout: 20_000 });
  await expect(see(page, "Set-off")).toBeVisible();
  await page.getByRole("button", { name: "Cancel receipt", exact: true }).click();
  await expect(dialog(page).getByText("half of a set-off")).toBeVisible();
  await dialog(page).getByLabel("Reason").fill("Set off by mistake");
  await dialog(page).getByRole("button", { name: "Cancel receipt", exact: true }).click();
  await expect(see(page, /cancelled\./)).toBeVisible({ timeout: 20_000 });
  await page.goto(c.url);
  await expect(page.getByRole("button", { name: "Set off", exact: true })).toBeVisible({ timeout: 20_000 });
});
