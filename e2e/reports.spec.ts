import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { createItem, openingStock, pickSearch, signIn, tag } from "./helpers";

// T11 reports flows (plan section 9): registers and GST tie, CSV, ageing to statement, stock, print, staff limits, 375px.
test.setTimeout(300_000);

const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
const INVOICE = /QAI\/\d{4}-\d{2}\/\d{4}/;
const CUSTOMER = "QA Report Cust";
const SUPPLIER = "QA Report Sup";

// An issued invoice of `qty` pieces (100 each plus 18% GST); returns its address and number.
async function invoice(page: Page, item: string, qty: string) {
  await page.goto("/sales/new");
  await pickSearch(page, page.locator("#contactId:visible"), CUSTOMER, CUSTOMER);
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

// A received bill of `qty` pieces at 100 each plus 18% GST.
async function bill(page: Page, item: string, qty: string) {
  await page.goto("/purchases/new");
  await pickSearch(page, page.locator("#supplierId"), SUPPLIER, SUPPLIER);
  await page.locator("#billNo").fill(`RPT-${tag()}`);
  await page.locator("#billDate").fill("2026-12-18");
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill(qty);
  await page.getByLabel("Line 1 rate", { exact: true }).fill("100");
  await page.getByLabel("Line 1 GST %", { exact: true }).fill("18");
  await expect(page.getByText("CGST", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Receive", exact: true }).click();
  await dialog(page).getByRole("button", { name: "No, add to stock", exact: true }).click(); // the item has opening stock
  await dialog(page).getByRole("button", { name: "Receive bill", exact: true }).click();
  await expect(page).toHaveURL(/\/purchases\/[a-z0-9]+$/, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Cancel bill", exact: true })).toBeVisible({ timeout: 20_000 });
}

const stripValue = (page: Page, label: string) => page.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd");
const amount = (text: string) => Number(text.replace(/[^0-9.-]/g, ""));
// December's taxable sales as the GST summary and the sales register show them.
async function decemberSales(page: Page) {
  await page.goto("/reports/gst-summary");
  const summary = amount(await page.locator('[data-slot="table-row"]').filter({ hasText: "Dec 2026" }).getByRole("cell").nth(1).innerText());
  await page.goto("/reports/sales-register?from=2026-12-01&to=2026-12-31");
  return { summary, register: amount(await stripValue(page, "Taxable value (₹)").innerText()) };
}
// The filter is named after who the report is about: Customer or Supplier.
const pickContact = (page: Page, name: string) => pickSearch(page, page.getByRole("combobox", { name: /^(Customer|Supplier)$/ }), name, name);
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const hub = (page: Page, name: string) => page.locator(`main a[href^="/reports/"]`).filter({ hasText: new RegExp(`^${name}`) });

test("owner: registers tie to GST, CSV, ageing to statement, stock, print", async ({ page, context }) => {
  const item = `QA Rpt ${tag()}`;
  await signIn(page, "OWNER");
  await createItem(page, { name: item, sku: item.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price: "100", reorder: "600" });
  await openingStock(page, [{ name: item, qty: "500", cost: "40" }]);
  const inv = await invoice(page, item, "2");
  await bill(page, item, "3");

  // The hub lists everything an owner may open.
  await page.goto("/reports");
  for (const name of ["Sales register", "Receivables", "Purchase register", "Payables", "GST summary", "Stock", "Production output"]) {
    await expect(hub(page, name)).toBeVisible();
  }

  // 1. The sales register of one customer: the invoice, its total, and a row that opens it.
  await page.goto("/reports/sales-register");
  await pickContact(page, CUSTOMER);
  await expect(page.getByRole("paragraph").filter({ hasText: /^Total$/ })).toBeVisible();
  const row = page.locator('[data-slot="table-row"]').filter({ hasText: inv.number });
  await expect(row).toContainText("236.00");
  await expect(stripValue(page, "Total")).toHaveText("236.00");

  // 2. The CSV has the same rows and the same total.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV", exact: true }).click();
  const csv = readFileSync(await (await download).path(), "utf8");
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  const lines = csv.trim().split("\r\n");
  expect(lines).toHaveLength(3); // heading, the invoice, the totals row
  expect(lines[1]).toContain(inv.number);
  expect(lines[1]).toContain("236.00");
  expect(lines[2]).toContain("236.00");

  await row.getByRole("link").first().click();
  await expect(page).toHaveURL(inv.url);

  // The GST summary's December row opens the registers for December. Its taxable sales also count credit and
  // debit notes (other specs leave some), which the register of invoices does not, so the two are compared by change below.
  await page.goto("/reports/gst-summary");
  const month = page.locator('[data-slot="table-row"]').filter({ hasText: "Dec 2026" }); // not the chart's hidden table
  await expect(month).toBeVisible();
  await expect(page.getByText("For your accountant to file. Moppo ERP does not file GST.")).toBeVisible();
  await month.getByRole("link", { name: "Sales", exact: true }).click();
  await expect(page).toHaveURL(/sales-register\?from=2026-12-01&to=2026-12-31/);

  // The purchase register and both ageing reports show their contact.
  await page.goto("/reports/purchase-register");
  await pickContact(page, SUPPLIER);
  await expect(page.getByRole("paragraph").filter({ hasText: /^Total$/ })).toBeVisible();
  await expect(page.locator('[data-slot="table-row"]').filter({ hasText: /RPT-/ })).toContainText("354.00");
  await page.goto("/reports/payables");
  await pickContact(page, SUPPLIER);
  await expect(page.locator('[data-slot="table-row"]').filter({ hasText: SUPPLIER })).toContainText("354.00");

  // 4. Ageing opens the statement, which ends at the contact's balance.
  await page.goto("/reports/receivables");
  await pickContact(page, CUSTOMER);
  await expect(page.locator('[data-slot="table-row"]').filter({ hasText: CUSTOMER })).toContainText("236.00");
  await page.locator('[data-slot="table-row"]').filter({ hasText: CUSTOMER }).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/reports\/statement\/[a-z0-9]+/);
  await expect(page.getByRole("heading", { name: CUSTOMER })).toBeVisible();
  await expect(page.locator('[data-slot="table-row"]').filter({ hasText: inv.number })).toContainText("236.00");
  await expect(stripValue(page, "Closing balance")).toHaveText("236.00");
  await expect(page.locator('[data-slot="table-row"]').filter({ hasText: "Opening balance" })).toBeVisible();

  // 6. The print view: company header, no navigation, no customer in the title.
  const popup = context.waitForEvent("page");
  await page.getByRole("button", { name: "Print", exact: true }).click();
  const print = await popup;
  await expect(print).toHaveURL(/\/reports\/print\/statement/);
  await expect(print.getByRole("heading", { name: /^QA e2e/ })).toBeVisible({ timeout: 30_000 });
  await expect(print.getByText(inv.number)).toBeVisible();
  await expect(print.locator('[data-slot="sidebar"]')).toHaveCount(0);
  await expect(print.getByLabel("Account menu")).toHaveCount(0);
  await expect(print).toHaveTitle(/^Statement, \d+ \w+ \d{4} to \d+ \w+ \d{4}/);
  expect(await print.title()).not.toContain(CUSTOMER);
  await print.close();

  // 5. Stock: valuation lists the item; low stock lists it too (500 on hand, reorder level 600).
  await page.goto("/reports/stock");
  await expect(page.getByRole("tab", { name: "Valuation" })).toBeVisible();
  await expect(page.locator('[data-slot="table-row"]').filter({ hasText: item })).not.toContainText("No cost set");
  await expect(stripValue(page, "Value (₹) at current cost")).toBeVisible();
  await page.getByRole("tab", { name: "Low stock" }).click();
  await expect(page.locator('[data-slot="table-row"]').filter({ hasText: item })).toBeVisible();
  await page.getByRole("tab", { name: "Movement" }).click();
  await expect(page.locator('[data-slot="table-row"]').filter({ hasText: item })).toBeVisible();

  // One more invoice of 100.00 before tax raises the GST summary and the sales register by the same amount.
  const before = await decemberSales(page);
  await invoice(page, item, "1");
  const after = await decemberSales(page);
  expect(after.summary - before.summary).toBeCloseTo(100, 2);
  expect(after.register - before.register).toBeCloseTo(100, 2);
});

test("a wrong range, an empty range and an unknown contact say so", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/reports/sales-register?from=2026-12-10&to=2026-12-01");
  await expect(page.getByText("Enter an end date on or after the start date.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Export CSV", exact: true })).toBeDisabled();

  await page.goto("/reports/sales-register?from=2020-01-01&to=2023-01-31");
  await expect(page.getByText("Choose a range of up to 2 years.")).toBeVisible();

  await page.goto("/reports/sales-register?from=2020-01-01&to=2020-01-31");
  await expect(page.getByText("No invoices in this period.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Export CSV", exact: true })).toBeDisabled();

  await page.goto("/reports/statement/cnotarealcontact000000000");
  await expect(page.getByText("This contact doesn't exist.")).toBeVisible();
  await page.getByText("Back to Receivables").click();
  await expect(page).toHaveURL(/\/reports\/receivables/);
});

test("staff see the sales register and stock only", async ({ page }) => {
  await signIn(page, "STAFF");
  await page.goto("/reports");
  await expect(page.getByRole("link", { name: /^Sales register/ })).toBeVisible();
  await expect(hub(page, "Stock")).toContainText("Movement and items below reorder level.");
  for (const name of ["GST summary", "Receivables", "Payables", "Purchase register", "Production output"]) {
    await expect(hub(page, name)).toHaveCount(0);
  }

  await page.goto("/reports/gst-summary");
  await expect(page.getByText("Not allowed for your role.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Export CSV" })).toHaveCount(0);

  await page.goto("/reports/stock");
  await expect(page.getByRole("tab", { name: "Movement" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Low stock" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Valuation" })).toHaveCount(0);
  await page.goto("/reports/sales-register");
  await expect(page.getByRole("heading", { name: "Sales register" })).toBeVisible();
});

// mobile after V1 (owner rule)
test.skip("every report fits a phone: only the table scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await signIn(page, "OWNER");
  const paths = [
    "/reports", "/reports/sales-register", "/reports/purchase-register", "/reports/gst-summary", "/reports/receivables", "/reports/payables",
    "/reports/production", "/reports/stock?tab=valuation", "/reports/stock?tab=movement", "/reports/stock?tab=low",
  ];
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
    expect(await noSideways(page), path).toBe(true);
  }
});

test("owner: the gross profit card opens its report, and an invoice shows its history", async ({ page }) => {
  const item = `QA Profit ${tag()}`;
  await signIn(page, "OWNER");
  await createItem(page, { name: item, sku: `QA-PR-${tag()}`, type: "Trading item", unit: "Piece", gst: "18", price: "100" });
  await openingStock(page, [{ name: item, qty: "10", cost: "40" }]);
  const inv = await invoice(page, item, "2");

  await page.goto(inv.url);
  await expect(page.getByText(`Invoice issued as ${inv.number}`)).toBeVisible();

  await page.goto("/dashboard");
  await page.locator('main a[href^="/reports/profit?from="]').first().click();
  await expect(page.getByRole("heading", { name: "Gross profit" })).toBeVisible();
  const row = page.locator('[data-slot="table-row"]').filter({ hasText: item });
  await expect(row).toContainText("200.00");
  await expect(row).toContainText("120.00");
  await expect(row).toContainText("60%");
  await page.screenshot({ path: `${process.env.E2E_SHOTS ?? "test-results"}/profit.png`, fullPage: true });

  await signIn(page, "STAFF");
  await page.goto("/reports/profit");
  await expect(page).not.toHaveURL(/reports\/profit/);
});
