import { mkdirSync } from "node:fs";
import { expect, test, type Page, type Route } from "@playwright/test";
import { createItem, openingStock, pickSearch, signIn, tag } from "./helpers";

// T10 payments flows (plan section 9). Each test uses its own customer or supplier, so balances start at zero.
test.setTimeout(240_000);

const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
const see = (page: Page, text: string) => page.getByText(text).locator("visible=true").first();
const INVOICE = /QAI\/\d{4}-\d{2}\/\d{4}/;
const RECEIPT = /RCT\/\d{4}-\d{2}\/\d{4}/;

// One sellable item for the whole file: price 100, 18% GST, so an invoice of n pieces is n x 118.00.
let itemName: string | null = null;
async function stocked(page: Page) {
  if (itemName) return itemName;
  const name = `QA Pay ${tag()}`;
  await createItem(page, { name, sku: name.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price: "100" });
  await openingStock(page, [{ name, qty: "500", cost: "40" }]);
  return (itemName = name);
}

// An issued invoice of `qty` pieces; returns its address and number.
async function invoice(page: Page, customer: string, qty: string) {
  const item = await stocked(page);
  await page.goto("/sales/new");
  await pickSearch(page, page.locator("#contactId:visible"), customer, customer);
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill(qty);
  await expect(page.getByText("Total", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/[a-z0-9]+$/, { timeout: 20_000 });
  await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Issue invoice", exact: true }).click();
  await expect(page.getByText(/Invoice .* issued\./)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeVisible({ timeout: 30_000 });
  const number = (await page.getByText(INVOICE).first().innerText()).match(INVOICE)![0];
  return { url: page.url(), number };
}

// A received bill of `qty` pieces at 100 each (plus 18% GST); returns its address.
async function bill(page: Page, supplier: string, qty: string) {
  const item = await stocked(page);
  const t = tag();
  await page.goto("/purchases/new");
  await pickSearch(page, page.locator("#supplierId"), supplier, supplier);
  await page.locator("#billNo").fill(`PAY-${t}`);
  await page.locator("#billDate").fill("2026-12-18");
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill(qty);
  await page.getByLabel("Line 1 rate", { exact: true }).fill("100");
  await page.getByLabel("Line 1 GST %", { exact: true }).fill("18");
  await expect(page.getByText("CGST", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Receive", exact: true }).click();
  // The item has opening stock dated after the bill, so the dialog asks.
  await dialog(page).getByRole("button", { name: "No, add to stock", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Receive bill", exact: true }).click();
  await expect(page).toHaveURL(/\/purchases\/[a-z0-9]+$/, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Cancel bill", exact: true })).toBeVisible({ timeout: 20_000 });
  return page.url();
}

type Entry = { direction?: "received" | "paid"; contact: string; amount: string; settle?: Record<string, string> };

// Fills the payment form and saves it; stops on the new payment's page and returns its number.
async function record(page: Page, o: Entry) {
  await page.goto(`/payments/new?direction=${o.direction ?? "received"}`);
  await pickSearch(page, page.locator("#contactId:visible"), o.contact, o.contact);
  await page.locator("#amount:visible").fill(o.amount);
  for (const [number, amount] of Object.entries(o.settle ?? {})) await page.getByLabel(`Settle ${number}`, { exact: true }).fill(amount);
  await save(page);
}

async function save(page: Page) {
  const button = page.getByRole("button", { name: /^Save (receipt|payment)$/ });
  await expect(button).toBeEnabled({ timeout: 15_000 });
  await button.click();
  await expect(page).toHaveURL(/\/payments\/[a-z0-9]+$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: /^(RCT|PMT)\// })).toBeVisible({ timeout: 15_000 });
  return (await page.getByRole("heading", { name: /^(RCT|PMT)\// }).innerText()).trim();
}

async function noSideways(page: Page, label: string) {
  await page.waitForLoadState("networkidle");
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(scroll, `sideways scroll on ${label}`).toBeLessThanOrEqual(client);
}

test("1 a part receipt leaves the invoice due the remainder and lowers the customer balance", async ({ page }) => {
  await signIn(page, "OWNER");
  const sale = await invoice(page, "QA Pay Cust 1", "10"); // 1,180.00
  await expect(see(page, "₹1,180.00")).toBeVisible();
  await page.getByRole("button", { name: "Record receipt", exact: true }).click();
  await expect(page.getByLabel(`Settle ${sale.number}`, { exact: true })).toHaveValue("1180", { timeout: 15_000 });
  await page.locator("#amount:visible").fill("400.00");
  await page.getByLabel(`Settle ${sale.number}`, { exact: true }).fill("400.00");
  await expect(see(page, "₹780.00")).toBeVisible({ timeout: 15_000 });
  const number = await save(page);
  expect(number).toMatch(RECEIPT);
  await expect(see(page, "₹400.00")).toBeVisible();

  await page.goto(sale.url);
  await expect(page.getByRole("link", { name: number })).toBeVisible();
  await expect(page.getByText("Due", { exact: true }).locator("xpath=following-sibling::dd").locator("visible=true").first()).toHaveText("₹780.00");

  await page.getByRole("link", { name: "QA Pay Cust 1" }).first().click();
  await expect(page.getByText("Balance", { exact: true }).first()).toBeVisible();
  await expect(see(page, "1 · ₹780.00")).toBeVisible();
});

test("1b from an invoice the Settle box follows the Amount until the user edits it", async ({ page }) => {
  await signIn(page, "OWNER");
  const sale = await invoice(page, "QA Pay Follow", "10"); // 1,180.00
  await page.getByRole("button", { name: "Record receipt", exact: true }).click();
  const box = page.getByLabel(`Settle ${sale.number}`, { exact: true });
  await expect(box).toHaveValue("1180", { timeout: 15_000 });
  await page.locator("#amount:visible").fill("600");
  await expect(box).toHaveValue("600");
  await page.locator("#amount:visible").fill("5000");
  await expect(box).toHaveValue("1180");
  await expect(page.getByText(/has only/)).toHaveCount(0);
  await page.locator("#amount:visible").fill("600");
  await box.fill("200");
  await page.locator("#amount:visible").fill("700");
  await expect(box).toHaveValue("200");

  // The open invoices don't load: it says so, and nothing can be saved.
  await page.route("**/payments/new*", (route) => {
    const body = route.request().postData() ?? "";
    return body.includes('"direction"') && !body.includes('"requestId"') ? route.abort() : route.continue();
  });
  await page.reload();
  await expect(page.getByText("Couldn't load the open invoices.", { exact: false })).toBeVisible({ timeout: 30_000 });
  await page.locator("#amount:visible").fill("50");
  await page.waitForTimeout(2_000);
  await expect(page.getByRole("button", { name: "Save receipt", exact: true })).toBeDisabled();
});

test("1c a link clicked while the receipt is saving is held back and the save finishes; amounts are left aligned", async ({ page }) => {
  await signIn(page, "OWNER");
  const sale = await invoice(page, "QA Pay Guard", "1"); // 118.00
  await page.getByRole("button", { name: "Record receipt", exact: true }).click();
  const box = page.getByLabel(`Settle ${sale.number}`, { exact: true });
  await expect(box).toHaveValue("118", { timeout: 15_000 });
  for (const field of [page.locator("#amount:visible"), box]) expect(await field.evaluate((el) => getComputedStyle(el).textAlign)).toMatch(/^(start|left)$/);
  const button = page.getByRole("button", { name: "Save receipt", exact: true });
  await expect(button).toBeEnabled({ timeout: 15_000 });
  const slow = (route: Route) => (route.request().method() === "POST" ? setTimeout(() => route.continue(), 3000) : route.continue());
  await page.route("**/payments/new*", slow);
  await button.click();
  await expect(page.getByRole("button", { name: "Saving…", exact: true })).toBeVisible();
  await page.locator("header.sticky a[href='/payments']").first().click();
  await expect(page.getByText("Saving. Please wait a moment.")).toBeVisible();
  await expect(page).toHaveURL(/\/payments\/[a-z0-9]+$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: RECEIPT })).toBeVisible({ timeout: 15_000 });
});

test("2 a receipt larger than the invoice keeps the rest on account, and a later invoice can use it", async ({ page }) => {
  await signIn(page, "OWNER");
  const first = await invoice(page, "QA Pay Cust 2", "1"); // 118.00
  await record(page, { contact: "QA Pay Cust 2", amount: "500.00", settle: { [first.number]: "118.00" } });
  await expect(page.getByText("Not yet matched", { exact: true }).locator("xpath=following-sibling::dd").locator("visible=true").first()).toHaveText("₹382.00");
  const paymentUrl = page.url();

  const second = await invoice(page, "QA Pay Cust 2", "1");
  await page.goto(paymentUrl);
  await page.getByRole("button", { name: "Settle invoices", exact: true }).click();
  await dialog(page).getByLabel(`Settle ${second.number}`, { exact: true }).fill("100.00");
  await expect(dialog(page).getByText("₹18.00 left")).toBeVisible({ timeout: 15_000 });
  await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Not yet matched", { exact: true }).locator("xpath=following-sibling::dd").locator("visible=true").first()).toHaveText("₹282.00");
});

test("3 a full payment to a supplier brings the bill's due to zero", async ({ page }) => {
  await signIn(page, "OWNER");
  const url = await bill(page, "QA Pay Sup 1", "10"); // 1,180.00
  await page.getByRole("button", { name: "Record payment", exact: true }).click();
  await expect(page.locator("#amount:visible")).toHaveValue("1180", { timeout: 15_000 });
  const number = await save(page);
  expect(number).toMatch(/^PMT\//);
  await page.goto(url);
  await expect(page.getByRole("link", { name: number })).toBeVisible();
  await expect(page.getByText("Due", { exact: true }).locator("xpath=following-sibling::dd").locator("visible=true").first()).toHaveText("₹0.00");
  await expect(page.getByText("Paid", { exact: true }).locator("xpath=following-sibling::dd").locator("visible=true").first()).toHaveText("₹1,180.00");
});

test("4 one receipt splits across two invoices", async ({ page }) => {
  await signIn(page, "OWNER");
  const a = await invoice(page, "QA Pay Cust 3", "1"); // 118.00
  const b = await invoice(page, "QA Pay Cust 3", "2"); // 236.00
  await record(page, { contact: "QA Pay Cust 3", amount: "354.00", settle: { [a.number]: "118.00", [b.number]: "236.00" } });
  await expect(page.getByRole("link", { name: a.number })).toBeVisible();
  await expect(page.getByRole("link", { name: b.number })).toBeVisible();
  for (const url of [a.url, b.url]) {
    await page.goto(url);
    await expect(page.getByText("Due", { exact: true }).locator("xpath=following-sibling::dd").locator("visible=true").first()).toHaveText("₹0.00");
  }
});

test("5 removing an allocation gives the invoice its due back", async ({ page }) => {
  await signIn(page, "OWNER");
  const sale = await invoice(page, "QA Pay Cust 4", "1");
  await record(page, { contact: "QA Pay Cust 4", amount: "118.00", settle: { [sale.number]: "118.00" } });
  await page.getByRole("button", { name: `Remove allocation to ${sale.number}`, exact: true }).click();
  await expect(dialog(page).getByText("₹118.00").first()).toBeVisible({ timeout: 15_000 });
  await dialog(page).locator("#remove-reason").fill("Wrong invoice");
  await dialog(page).getByRole("button", { name: "Remove allocation", exact: true }).click();
  await expect(page.getByText(`Taken off ${sale.number}.`)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Not yet matched", { exact: true }).locator("xpath=following-sibling::dd").locator("visible=true").first()).toHaveText("₹118.00");
  await page.goto(sale.url);
  await expect(page.getByText("Due", { exact: true }).locator("xpath=following-sibling::dd").locator("visible=true").first()).toHaveText("₹118.00");
});

test("6 the owner cancels a receipt with a reason; staff are not offered it", async ({ page }) => {
  await signIn(page, "OWNER");
  await record(page, { contact: "QA Pay Cust 5", amount: "100.00" });
  const url = page.url();
  const number = (await page.getByRole("heading", { name: RECEIPT }).innerText()).trim();

  await signIn(page, "STAFF");
  await page.goto(url);
  await expect(page.getByRole("heading", { name: number })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel receipt", exact: true })).toHaveCount(0);

  await signIn(page, "OWNER");
  await page.goto(url);
  await page.getByRole("button", { name: "Cancel receipt", exact: true }).click();
  await dialog(page).locator("#cancel-reason").fill("QA entered twice");
  await dialog(page).getByRole("button", { name: "Cancel receipt", exact: true }).click();
  await expect(page.getByText(`${number} cancelled.`)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Reason: QA entered twice/)).toBeVisible();
  await expect(page.getByRole("heading", { name: number })).toBeVisible();
});

test("7 staff can record a receipt, but cannot take an allocation off or cancel", async ({ page }) => {
  await signIn(page, "OWNER");
  const sale = await invoice(page, "QA Pay Cust 6", "1");
  await signIn(page, "STAFF");
  await record(page, { contact: "QA Pay Cust 6", amount: "200.00", settle: { [sale.number]: "118.00" } });
  await expect(page.getByText("Not yet matched", { exact: true }).locator("xpath=following-sibling::dd").locator("visible=true").first()).toHaveText("₹82.00");
  await expect(page.getByRole("button", { name: "Cancel receipt", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Remove allocation to ${sale.number}`, exact: true })).toHaveCount(0);
});

test("8 settling more than an invoice's due is refused and the message names the due", async ({ page }) => {
  await signIn(page, "OWNER");
  const sale = await invoice(page, "QA Pay Cust 7", "1");
  await page.goto("/payments/new?direction=received");
  await pickSearch(page, page.locator("#contactId:visible"), "QA Pay Cust 7", "QA Pay Cust 7");
  await page.locator("#amount:visible").fill("500.00");
  await page.getByLabel(`Settle ${sale.number}`, { exact: true }).fill("200.00");
  await expect(page.getByRole("alert").filter({ hasText: `${sale.number} has only ₹118.00 due.` })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Save receipt", exact: true })).toBeDisabled();
});

test("9 cancelling an invoice that has a payment is refused and names the payment", async ({ page }) => {
  await signIn(page, "OWNER");
  const sale = await invoice(page, "QA Pay Cust 8", "1");
  await record(page, { contact: "QA Pay Cust 8", amount: "118.00", settle: { [sale.number]: "118.00" } });
  const number = (await page.getByRole("heading", { name: RECEIPT }).innerText()).trim();
  await page.goto(sale.url);
  await expect(page.getByText(`This invoice has payments (${number}).`)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Cancel invoice", exact: true })).toHaveCount(0);
});

test("10 a receipt cannot be made out to a supplier", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/payments/new?direction=received");
  await page.locator("#contactId:visible").fill("QA Pay Sup 1");
  await expect(page.getByText("No customers match.")).toBeVisible({ timeout: 15_000 });
});

test("11 the list and the contact balance fit a 375 wide phone", async ({ page }) => {
  await signIn(page, "OWNER");
  const sale = await invoice(page, "QA Pay Cust 9", "10"); // 1,180.00
  await record(page, { contact: "QA Pay Cust 9", amount: "400.00", settle: { [sale.number]: "400.00" } });
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/payments");
  await expect(page.getByText("QA Pay Cust 9").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("₹400.00").first()).toBeVisible();
  await noSideways(page, "/payments");
  await page.goto("/payments/new?direction=received");
  await noSideways(page, "/payments/new");
  await page.goto(page.url().replace(/\/payments.*/, "/contacts?q=QA+Pay+Cust+9"));
  await page.getByText("QA Pay Cust 9").first().click();
  await expect(page.getByText("Balance", { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  await expect(see(page, "1 · ₹780.00")).toBeVisible();
  await noSideways(page, "contact balance");
  await page.goto(sale.url);
  await expect(see(page, "Payments")).toBeVisible();
  await noSideways(page, "invoice with payments");
});

// Screenshots for the handoff (dark and light, 360 and desktop). Saved outside the repo.
const SHOTS = process.env.T10_SHOTS;
// Walk-in cash sale: Walk-in customer, one item, Save draft, Issue, switch Paid now, confirm.
async function walkInSale(page: Page, qty: string) {
  const item = await stocked(page);
  await page.goto("/sales/new");
  await page.getByRole("button", { name: "Walk-in customer", exact: true }).click();
  await expect(page.getByText("Walk-in customer").locator("visible=true").first()).toBeVisible();
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill(qty);
  await expect(page.getByText("Total", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/[a-z0-9]+$/, { timeout: 20_000 });
  await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
  await dialog(page).getByRole("switch", { name: "Paid now" }).click();
}

test("13 a walk-in cash sale is issued and paid in full in one go", async ({ page }) => {
  await signIn(page, "OWNER");
  await walkInSale(page, "1");
  await expect(dialog(page).locator("#paid-amount")).toHaveValue("118");
  await dialog(page).getByRole("button", { name: "Issue and take payment", exact: true }).click();
  await expect(page.getByText(/Invoice .* issued and paid\./)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-slot=badge]", { hasText: /^Paid$/ }).locator("visible=true").first()).toBeVisible();
  await expect(page.getByRole("link", { name: RECEIPT }).first()).toBeVisible();
});

test("14 a part payment at the counter leaves the rest due; a bad amount is refused", async ({ page }) => {
  await signIn(page, "OWNER");
  await walkInSale(page, "1");
  await dialog(page).locator("#paid-amount").fill("500");
  await dialog(page).getByRole("button", { name: "Issue and take payment", exact: true }).click();
  await expect(dialog(page).getByRole("alert")).toContainText(/118/, { timeout: 20_000 });
  await dialog(page).locator("#paid-amount").fill("100");
  await dialog(page).getByRole("button", { name: "Issue and take payment", exact: true }).click();
  await expect(page.getByText(/Invoice .* issued and paid\./)).toBeVisible({ timeout: 20_000 });
  await expect(see(page, "Part paid")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("₹18.00").locator("visible=true").first()).toBeVisible();
});

test("12 payments screens fit in dark and light", async ({ page }) => {
  test.skip(!SHOTS, "set T10_SHOTS to a folder to save screenshots");
  await signIn(page, "OWNER");
  const sale = await invoice(page, "QA Pay Cust 9", "3"); // 354.00, with the 1,180.00 invoice from test 11 still open
  await record(page, { contact: "QA Pay Cust 9", amount: "500.00", settle: { [sale.number]: "354.00" } });
  const payment = page.url();
  const contactLink = await page.getByRole("link", { name: "QA Pay Cust 9" }).first().getAttribute("href");
  const paths = {
    list: "/payments",
    "list-paid": "/payments?direction=PAID",
    new: `/payments/new?direction=received&contact=${contactLink!.split("/").pop()}`,
    view: payment,
    contact: contactLink!,
    invoice: sale.url,
  };
  for (const scheme of ["dark", "light"] as const) {
    mkdirSync(`${SHOTS}/${scheme}`, { recursive: true });
    await page.emulateMedia({ colorScheme: scheme });
    for (const [w, h] of [[360, 740], [1280, 800]]) {
      await page.setViewportSize({ width: w, height: h });
      for (const [name, path] of Object.entries(paths)) {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await noSideways(page, `${name} ${scheme} ${w}`);
        await page.screenshot({ path: `${SHOTS}/${scheme}/payments-${name}-${w}.png`, fullPage: true });
      }
    }
  }
});
