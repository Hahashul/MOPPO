import { expect, test, type Page } from "@playwright/test";
import { createItem, openingStock, pickSearch, signIn, tag } from "./helpers";

// FIX_PLAN batch 7, screen side: addresses, warnings, copies and the WhatsApp link. No message is ever sent.
// E2E_SHOTS=<folder> also saves light and dark screenshots.
test.setTimeout(300_000);

const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
const see = (page: Page, text: string | RegExp) => page.getByText(text).locator("visible=true").first();

async function shots(page: Page, name: string) {
  const dir = process.env.E2E_SHOTS;
  if (!dir) return;
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: `${dir}/${name}-${colorScheme}.png`, fullPage: true });
  }
}

async function customer(page: Page, fields: Record<string, string>) {
  const name = `QA Print Cust ${tag()}`;
  await page.goto("/contacts/new");
  await page.locator("#name:visible").fill(name);
  for (const [id, value] of Object.entries(fields)) await page.locator(`#${id}:visible`).fill(value);
  await page.getByRole("button", { name: "Add contact", exact: true }).click();
  await expect(page).toHaveURL(/\/contacts\/(?!new$)[a-z0-9]+$/);
  return { name, id: page.url().split("/").pop()! };
}

async function invoice(page: Page, who: string, item: string, qty: string) {
  await page.goto("/sales/new");
  await pickSearch(page, page.locator("#contactId:visible"), who, who);
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill(qty);
}

async function saveAndIssue(page: Page) {
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Issue invoice", exact: true }).click();
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeVisible({ timeout: 30_000 });
  return { number: (await page.getByRole("heading", { level: 1 }).innerText()).trim(), url: new URL(page.url()).pathname };
}

test("addresses, warnings, copies, words and WhatsApp on the printed invoice and statement", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = `QA Print ${tag()}`;
  await createItem(page, { name: item, sku: item.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price: "100" });
  await openingStock(page, [{ name: item, qty: "1000", cost: "40" }]);

  // No address and a big invoice: the form says so and still saves.
  const bare = await customer(page, { state: "Maharashtra" });
  await invoice(page, bare.name, item, "500");
  await expect(see(page, "No address saved.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit contact" })).toHaveAttribute("href", `/contacts/${bare.id}/edit`);
  await expect(see(page, "Invoices of ₹50,000 or more need the customer's address, even without a GSTIN.")).toBeVisible({ timeout: 15_000 });
  await shots(page, "form-no-address");

  const who = await customer(page, { phone: "+91 98765 43210", addressLine: "12 Ring Road", city: "Surat", state: "Gujarat", pincode: "395002" });
  await invoice(page, who.name, item, "50");
  await expect(see(page, "12 Ring Road, Surat 395002, Gujarat")).toBeVisible();
  await page.getByRole("switch").click();
  await page.locator('[id="deliveryAddress.line1"]').fill("Godown 4");
  await page.locator('[id="deliveryAddress.city"]').fill("Pune");
  await shots(page, "form-delivery");
  const sale = await saveAndIssue(page);

  await page.goto(`${sale.url}/print`);
  const paper = page.locator("article");
  await expect(paper).toHaveCount(1);
  await expect(paper).toContainText("12 Ring Road, Surat 395002, Gujarat");
  await expect(paper).toContainText("Phone +91 98765 43210");
  await expect(paper).toContainText("Deliver toGodown 4Pune");
  await expect(paper).toContainText("Reverse charge: No");
  await expect(paper).toContainText("Place of supply: Gujarat (24)");
  await expect(paper).toContainText("Amount in words: Rupees five thousand nine hundred only");
  await expect(paper).toContainText("Amount due₹5,900.00");
  await expect(paper).toContainText("Authorised signatory");
  await expect(paper).toContainText("Original for recipient");
  await expect(page).toHaveTitle(new RegExp(sale.number.replace(/\//g, ".")));

  const share = page.getByRole("link", { name: "Share on WhatsApp" }).or(page.getByRole("button", { name: "Share on WhatsApp" }));
  const href = new URL((await share.getAttribute("href"))!);
  expect(href.origin + href.pathname).toBe("https://wa.me/919876543210");
  expect(href.searchParams.get("text")).toContain(`Hello ${who.name}, invoice ${sale.number} dated `);
  expect(href.searchParams.get("text")).toContain("Total ₹5,900.00, due ₹5,900.00 by ");

  await page.getByRole("checkbox", { name: "Duplicate for transporter" }).click();
  await page.getByRole("checkbox", { name: "Triplicate for supplier" }).click();
  await expect(paper).toHaveCount(3);
  await shots(page, "invoice-print");
  await page.emulateMedia({ media: "print", colorScheme: "dark" });
  await expect(page.getByText("Print or save as PDF")).toBeHidden();
  const pdf = await page.pdf({ preferCSSPageSize: true });
  if (process.env.E2E_SHOTS) (await import("node:fs")).writeFileSync(`${process.env.E2E_SHOTS}/invoice.pdf`, pdf);
  await page.emulateMedia({ media: "screen" });
  for (const copy of ["Original for recipient", "Duplicate for transporter", "Triplicate for supplier"]) await page.getByRole("checkbox", { name: copy }).click();
  await expect(see(page, "Choose a copy.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeDisabled();

  await page.goto(`/reports/statement/${who.id}`);
  const statement = new URL((await share.getAttribute("href"))!);
  expect(statement.searchParams.get("text")).toMatch(/your statement up to .+\. Balance due ₹5,900\.00\./);
});
