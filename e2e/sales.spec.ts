import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { createItem, onHandRow, openingStock, pickSearch, signIn, tag } from "./helpers";

// T09 sales flows (plan section 9). Every test makes its own item, so runs never touch each other's stock.
test.setTimeout(240_000);

const NUMBER = /QAI\/\d{4}-\d{2}\/\d{4}/;
const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');

// A sellable item with a price and some stock.
async function sellable(page: Page, stock: string, price = "100") {
  const name = `QA Sale ${tag()}`;
  await createItem(page, { name, sku: name.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price });
  await openingStock(page, [{ name, qty: stock, cost: "40" }]);
  return name;
}

// New invoice for one customer and some lines; stops on the saved draft's page.
async function draft(page: Page, customer: string, lines: { item: string; qty: string }[]) {
  await page.goto("/sales/new");
  await pickSearch(page, page.locator("#contactId:visible"), customer, customer);
  for (let i = 0; i < lines.length; i++) {
    const n = i + 1;
    if (n > 1) await page.getByRole("button", { name: "Add line", exact: true }).click();
    await pickSearch(page, page.getByLabel(`Line ${n} item`, { exact: true }), lines[i].item, lines[i].item);
    await page.getByLabel(`Line ${n} quantity`, { exact: true }).fill(lines[i].qty);
  }
  // The totals come from the service; wait for them before saving.
  await expect(page.getByText("Total", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/sales\/[a-z0-9]+$/);
}

async function issue(page: Page) {
  await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Issue invoice", exact: true }).click();
  await expect(page.getByText(/Invoice .* issued\./)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeVisible({ timeout: 30_000 });
}

async function noSideways(page: Page, label: string) {
  await page.waitForLoadState("networkidle");
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(scroll, `sideways scroll on ${label}`).toBeLessThanOrEqual(client);
}

const stockOf = async (page: Page, item: string) => (await onHandRow(page, item)).match(/(\d+(?:\.\d+)?)\s*Piece/)?.[1];

test("1 same-state invoice: issue takes a number, splits GST into CGST and SGST, lowers stock", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = await sellable(page, "10");
  await draft(page, "QA Customer", [{ item, qty: "2" }]);
  await expect(page.getByText("Draft invoice").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("CGST").first()).toBeVisible();
  await expect(page.getByText("SGST").first()).toBeVisible();
  await expect(page.getByText("236.00").locator("visible=true").first()).toBeVisible();
  expect(await stockOf(page, item)).toBe("10"); // a draft takes nothing
  await page.goBack();
  await page.goBack().catch(() => undefined);
  await page.goto("/sales");
  await expect(page.getByText("No number yet").or(page.getByText("Draft")).first()).toBeVisible();
  // The customer name links to the contact; the Number cell opens the invoice.
  await page.getByRole("row").filter({ hasText: "QA Customer" }).getByRole("link", { name: "Draft", exact: true }).first().click();
  await issue(page);
  await expect(page.getByText(NUMBER).first()).toBeVisible();
  expect(await stockOf(page, item)).toBe("8");
});

test("2 other-state customer gets IGST", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = await sellable(page, "10");
  await draft(page, "QA Delhi Customer", [{ item, qty: "1" }]);
  await expect(page.getByText("IGST").first()).toBeVisible();
  await expect(page.getByText("CGST")).toHaveCount(0);
  await issue(page);
  await expect(page.getByText("IGST").first()).toBeVisible();
});

test("3 composition company gets a bill of supply with no GST", async ({ page }) => {
  await signIn(page, "COMP");
  const item = await sellable(page, "10");
  await draft(page, "QA Comp Customer", [{ item, qty: "1" }]);
  await expect(page.getByText("Bill of supply, no GST charged.").first()).toBeVisible();
  await issue(page);
  await page.getByRole("button", { name: "Print", exact: true }).click();
  await expect(page).toHaveURL(/\/print$/);
  await expect(page.getByText("Bill of supply").first()).toBeVisible();
  await expect(page.getByText("Tax invoice")).toHaveCount(0);
  await expect(page.getByText("CGST")).toHaveCount(0);
});

test("4 a shortage names the item and stops Issue", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = await sellable(page, "1");
  await draft(page, "QA Customer", [{ item, qty: "3" }]);
  await expect(page.getByText(/Short of/).first()).toContainText(item);
  await expect(page.getByRole("button", { name: "Issue invoice", exact: true })).toBeDisabled();
});

test("5 owner cancels with a reason; stock comes back, the number stays; staff cannot cancel", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = await sellable(page, "10");
  await draft(page, "QA Customer", [{ item, qty: "4" }]);
  await issue(page);
  const url = page.url();
  const number = (await page.getByText(NUMBER).first().innerText()).match(NUMBER)![0];
  expect(await stockOf(page, item)).toBe("6");

  await signIn(page, "STAFF");
  await page.goto(url);
  await expect(page.getByText(number).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel invoice", exact: true })).toHaveCount(0);

  await signIn(page, "OWNER");
  await page.goto(url);
  await page.getByRole("button", { name: "Cancel invoice", exact: true }).click();
  await dialog(page).locator("#cancel-reason").fill("QA customer returned the goods");
  await expect(dialog(page).getByText("Back in stock")).toBeVisible({ timeout: 15_000 });
  await dialog(page).getByRole("button", { name: "Cancel invoice", exact: true }).click();
  await expect(page.getByText(`Invoice ${number} cancelled.`)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Cancelled").first()).toBeVisible();
  await expect(page.getByText(number).first()).toBeVisible();
  expect(await stockOf(page, item)).toBe("10");

  // The print page keeps the number and shows the cancelled mark.
  await page.goto(`${url}/print`);
  await expect(page.getByText("CANCELLED").first()).toBeVisible();
  await expect(page.getByText(number).first()).toBeVisible();
});

test("6 print page shows the totals and the footer, and the app chrome is hidden when printing", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = await sellable(page, "10");
  await draft(page, "QA Customer", [{ item, qty: "2" }]);
  await issue(page);
  await page.getByRole("button", { name: "Print", exact: true }).click();
  await expect(page).toHaveURL(/\/print$/);
  await expect(page.getByText("Tax invoice").first()).toBeVisible();
  await expect(page.getByText("236.00").first()).toBeVisible();
  await expect(page.getByText("QA footer: thank you for your business")).toBeVisible();
  await expect(page.getByText("Print or save as PDF")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByText("Print or save as PDF")).toBeHidden();
  await expect(page.getByText("Tax invoice").first()).toBeVisible();
});

test("7 list, form and view fit 360px with no sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signIn(page, "OWNER");
  const item = await sellable(page, "10");
  await draft(page, "QA Customer", [{ item, qty: "2" }]);
  await noSideways(page, "draft view");
  await issue(page);
  await noSideways(page, "issued view");
  await page.goto("/sales");
  await noSideways(page, "list");
  await page.goto("/sales/new");
  await noSideways(page, "new invoice");
  await page.goBack();
});

test("8 owner changes the quantity of an issued invoice with a reason; the number stays and stock follows", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = await sellable(page, "10");
  await draft(page, "QA Customer", [{ item, qty: "2" }]);
  await issue(page);
  const view = page.url();
  const number = (await page.getByText(NUMBER).first().innerText()).match(NUMBER)![0];
  await page.getByRole("button", { name: "Edit invoice", exact: true }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await expect(page.getByRole("button", { name: "Save changes", exact: true })).toBeDisabled();
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("3");
  await expect(page.getByRole("button", { name: "Save changes", exact: true })).toBeDisabled(); // a reason is needed first
  await page.locator("#reason").fill("QA customer wanted one more");
  await expect(page.getByText("Changes").first()).toBeVisible();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText(`Invoice ${number} amended. The number is unchanged.`)).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(view);
  await expect(page.getByText(number).first()).toBeVisible();
  await expect(page.getByText(/Amended on/).first()).toBeVisible();
  await expect(page.getByText("354.00").locator("visible=true").first()).toBeVisible();
  expect(await stockOf(page, item)).toBe("7");
  await page.goto(`${view}/print`);
  await expect(page.getByText(/Amended on/).first()).toBeVisible();
});

test("9 an owner changes the customer; the Changes panel shows the tax moving to IGST", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = await sellable(page, "10");
  await draft(page, "QA Customer", [{ item, qty: "1" }]);
  await issue(page);
  const view = page.url();
  await page.goto(`${view}/edit`);
  await pickSearch(page, page.locator("#contactId:visible"), "QA Delhi Customer", "QA Delhi Customer");
  await page.locator("#reason").fill("QA billed the wrong branch");
  await expect(page.getByText("Changes").first()).toBeVisible();
  await expect(page.getByText("IGST").first()).toBeVisible();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText(/amended\. The number is unchanged\./)).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText("IGST").first()).toBeVisible();
  await expect(page.getByText("QA Delhi Customer").first()).toBeVisible();
});

test("9b staff can change the quantity of an issued invoice, but price, GST % and customer are locked", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = await sellable(page, "10");
  await draft(page, "QA Customer", [{ item, qty: "1" }]);
  // The GST % is a list of the slabs.
  await page.getByRole("button", { name: "Edit draft", exact: true }).click();
  await page.getByLabel("Line 1 GST %", { exact: true }).click();
  for (const slab of ["0%", "0.25%", "3%", "5%", "12%", "18%", "28%"]) await expect(page.getByRole("option", { name: slab, exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto(page.url().replace(/\/edit$/, ""));
  await issue(page);
  const view = page.url();
  await signIn(page, "STAFF");
  await page.goto(`${view}/edit`);
  await expect(page.getByLabel("Line 1 price", { exact: true })).toBeDisabled();
  await expect(page.getByLabel("Line 1 GST %", { exact: true })).toBeDisabled();
  await expect(page.locator("#contactId:visible")).toBeDisabled();
  await expect(page.getByText("Only an owner or admin can change them.")).toBeVisible();
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("2");
  await page.locator("#reason").fill("QA one more piece");
  await expect(page.getByText("Changes").first()).toBeVisible();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText(/amended\. The number is unchanged\./)).toBeVisible({ timeout: 20_000 });
});

test("10 an edit that needs more stock than there is cannot be saved", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = await sellable(page, "5");
  await draft(page, "QA Customer", [{ item, qty: "4" }]);
  await issue(page);
  await page.goto(`${page.url()}/edit`);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("9");
  await page.locator("#reason").fill("QA asked for too many");
  await expect(page.getByText(/Short by/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes", exact: true })).toBeDisabled();
});

test("11 cancelling after an edit puts back the edited quantity", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = await sellable(page, "10");
  await draft(page, "QA Customer", [{ item, qty: "2" }]);
  await issue(page);
  const view = page.url();
  const number = (await page.getByText(NUMBER).first().innerText()).match(NUMBER)![0];
  await page.goto(`${view}/edit`);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("5");
  await page.locator("#reason").fill("QA bigger order");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText(/amended\. The number is unchanged\./)).toBeVisible({ timeout: 20_000 });
  expect(await stockOf(page, item)).toBe("5");
  await page.goto(view);
  await page.getByRole("button", { name: "Cancel invoice", exact: true }).click();
  await dialog(page).locator("#cancel-reason").fill("QA changed their mind");
  await dialog(page).getByRole("button", { name: "Cancel invoice", exact: true }).click();
  await expect(page.getByText(`Invoice ${number} cancelled.`)).toBeVisible({ timeout: 20_000 });
  expect(await stockOf(page, item)).toBe("10");
});

// Screenshots for the handoff (dark and light, 360 and desktop). Saved outside the repo.
const SHOTS = process.env.T09_SHOTS;
test("12 sales screens fit in dark and light", async ({ page }) => {
  test.skip(!SHOTS, "set T09_SHOTS to a folder to save screenshots");
  await signIn(page, "OWNER");
  const item = await sellable(page, "10");
  await draft(page, "QA Customer", [{ item, qty: "2" }]);
  await issue(page);
  const view = page.url();
  const paths = { list: "/sales", new: "/sales/new", view, edit: `${view}/edit`, print: `${view}/print` };
  for (const scheme of ["dark", "light"] as const) {
    mkdirSync(`${SHOTS}/${scheme}`, { recursive: true });
    await page.emulateMedia({ colorScheme: scheme });
    for (const [w, h] of [[360, 740], [1280, 800]]) {
      await page.setViewportSize({ width: w, height: h });
      for (const [name, path] of Object.entries(paths)) {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await noSideways(page, `${name} ${scheme} ${w}`);
        await page.screenshot({ path: `${SHOTS}/${scheme}/sales-${name}-${w}.png`, fullPage: true });
      }
    }
  }
});

test("13 invoice prefix and footer are set in Settings > Company and used on the next invoice", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signIn(page, "COMP");
  await page.goto("/settings/company");
  await noSideways(page, "company settings");
  await page.locator("#invoicePrefix:visible").fill("qa9");
  await expect(page.locator("#invoicePrefix:visible")).toHaveValue("QA9");
  await page.locator("#invoiceFooter:visible").fill("QA comp footer line");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Company details saved.")).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await expect(page.locator("#invoicePrefix:visible")).toHaveValue("QA9");
  await expect(page.locator("#invoiceFooter:visible")).toHaveValue("QA comp footer line");

  await page.locator("#invoicePrefix:visible").fill("AB-1");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Use 1 to 3 letters or digits.")).toBeVisible();

  const item = await sellable(page, "5");
  await draft(page, "QA Comp Customer", [{ item, qty: "1" }]);
  await issue(page);
  await expect(page.getByText(/QA9\/\d{4}-\d{2}\/\d{4}/).first()).toBeVisible();
  await page.getByRole("button", { name: "Print", exact: true }).click();
  await expect(page.getByText("QA comp footer line")).toBeVisible();

  await signIn(page, "STAFF");
  await page.goto("/settings/company");
  await expect(page.getByText("Invoice prefix").first()).toBeVisible();
  await expect(page.locator("#invoicePrefix:visible")).toHaveCount(0);
});
