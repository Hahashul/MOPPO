import { expect, test, type Page } from "@playwright/test";
import { createItem, openingStock, pickSearch, signIn, tag } from "./helpers";

// FIX_PLAN batch 6, screen side: the accountant's page, its CSVs, the turnover setting and unit GST codes.
// E2E_SHOTS=<folder> also saves light and dark screenshots.
test.setTimeout(240_000);

const see = (page: Page, text: string | RegExp) => page.getByText(text).locator("visible=true").first();
const thisMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
const part = (page: Page, name: string | RegExp) => page.getByRole("region", { name });

async function shots(page: Page, name: string) {
  const dir = process.env.E2E_SHOTS;
  if (!dir) return;
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: `${dir}/${name}-${colorScheme}.png`, fullPage: true });
  }
}

async function turnover(page: Page, value: "Yes" | "No") {
  await page.goto("/settings/company");
  await page.locator("#gstin").fill("27ABCDE1234F1Z5"); // the seeded QA number does not pass the form's check
  await page.locator("#turnoverAbove5Cr").click();
  await page.getByRole("option", { name: value, exact: true }).click();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(see(page, "Company details saved.")).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await expect(page.locator("#turnoverAbove5Cr")).toContainText(value);
}

test("the accountant's page shows a month's figures, what to fix, and downloads each part", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = `QA Gst ${tag()}`;
  await createItem(page, { name: item, sku: item.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price: "100" });
  await openingStock(page, [{ name: item, qty: "5", cost: "40" }]);

  const customer = `QA Gst Buyer ${tag()}`;
  await page.goto("/contacts/new");
  await page.locator("#name").fill(customer);
  await page.locator("#state").fill("Maharashtra");
  await page.getByRole("button", { name: /^(Add|Save) contact$/ }).click();
  await expect(page).toHaveURL(/\/contacts\/(?!new$)[a-z0-9]+$/, { timeout: 20_000 });

  await page.goto("/sales/new");
  await pickSearch(page, page.locator("#contactId:visible"), customer, customer);
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("1");
  await expect(see(page, "118.00")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: "Issue invoice", exact: true }).click();
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeVisible({ timeout: 30_000 });
  const number = (await page.getByRole("heading", { level: 1 }).innerText()).trim();

  // Last month is the default; this month is still open.
  await page.goto("/reports");
  await page.getByRole("link", { name: /For your accountant/ }).click();
  await expect(page).toHaveURL(/\/reports\/accountant$/);
  await expect(page.locator("#month")).not.toHaveValue(thisMonth());
  await page.locator("#month").fill(thisMonth());
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(see(page, "This month is still open and can change.")).toBeVisible({ timeout: 30_000 });

  // The item has no HSN code, so it is listed to fix and counted on a "No HSN" row.
  await expect(part(page, "Needs fixing").getByRole("listitem").filter({ hasText: item })).toContainText("no HSN code of 4 digits");
  await expect(part(page, "HSN summary")).toContainText("No HSN");
  await expect(part(page, "Documents issued")).toContainText(number);
  await shots(page, "accountant");

  for (const [name, file] of [["B2B and large B2C documents", "gst-invoices"], ["Other B2C, by state and rate", "gst-b2c"], ["HSN summary", "gst-hsn"], ["Documents issued", "gst-documents"]]) {
    const button = part(page, name).getByRole("button", { name: "Export CSV" });
    if (await button.isDisabled()) continue; // nothing of that kind this month
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), button.click()]);
    expect(download.suggestedFilename(), file).toContain(".csv");
  }

  // Above ₹5 crore the report asks for 6 digits.
  await turnover(page, "Yes");
  await page.goto(`/reports/accountant?month=${thisMonth()}`);
  await expect(part(page, "Needs fixing").getByRole("listitem").filter({ hasText: item })).toContainText("6 digits");
  await turnover(page, "No");
});

test("a unit keeps its GST code; staff may not open the accountant's page", async ({ page }) => {
  await signIn(page, "OWNER");
  const unit = `U${tag().slice(-8)}`;
  await page.goto("/settings/item-setup");
  await page.getByRole("tab", { name: "Units" }).click();
  await page.getByRole("button", { name: "Add unit" }).first().click();
  await page.locator("#setup-name").fill(unit);
  await page.locator("#unit-gst").fill("nos");
  await page.getByRole("dialog").getByRole("button", { name: "Add unit", exact: true }).click();
  await expect(page.getByRole("row").filter({ hasText: unit })).toContainText("NOS", { timeout: 20_000 });
  await page.reload();
  await page.getByRole("tab", { name: "Units" }).click();
  await expect(page.getByRole("row").filter({ hasText: unit })).toContainText("NOS");
  await shots(page, "unit-gst-code");

  await signIn(page, "STAFF");
  await page.goto("/reports/accountant");
  await expect(see(page, "Not allowed for your role.")).toBeVisible();
});
