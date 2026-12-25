import { expect, test, type Page } from "@playwright/test";
import { createItem, onHandRow, openingStock, pickSearch, signIn, tag } from "./helpers";

// Credit and debit notes, in the browser. Own item and customer, so stock and balances start known.
// E2E_SHOTS=<folder> also saves light and dark screenshots.
test.setTimeout(240_000);

const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
const see = (page: Page, text: string | RegExp) => page.getByText(text).locator("visible=true").first();
const stockOf = async (page: Page, item: string) => (await onHandRow(page, item)).match(/(\d+(?:\.\d+)?)\s*Piece/)?.[1];

async function shots(page: Page, name: string) {
  const dir = process.env.E2E_SHOTS;
  if (!dir) return;
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: `${dir}/${name}-${colorScheme}.png`, fullPage: true });
  }
}

/** A new item (10 in stock, 100 + 18% GST), a new customer and an issued invoice for 5: 590.00. */
async function sold(page: Page) {
  const item = `QA Note ${tag()}`;
  await createItem(page, { name: item, sku: item.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price: "100" });
  await openingStock(page, [{ name: item, qty: "10", cost: "40" }]);
  const customer = `QA Note Cust ${tag()}`;
  await page.goto("/contacts/new");
  await page.locator("#name:visible").fill(customer);
  await page.locator("#state:visible").fill("Maharashtra");
  await page.getByRole("button", { name: "Add contact", exact: true }).click();
  await expect(page).toHaveURL(/\/contacts\/(?!new$)[a-z0-9]+$/);
  const contactId = page.url().split("/").pop()!;

  await page.goto("/sales/new");
  await pickSearch(page, page.locator("#contactId:visible"), customer, customer);
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("5");
  await expect(see(page, "590.00")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Issue invoice", exact: true }).click();
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeVisible({ timeout: 30_000 });
  const number = (await page.getByRole("heading", { level: 1 }).innerText()).trim();
  return { item, customer, contactId, number, url: new URL(page.url()).pathname };
}

async function openReturn(page: Page, url: string) {
  await page.goto(url);
  await page.getByRole("button", { name: "Return or correct", exact: true }).click();
  await expect(page).toHaveURL(/\/return$/);
}

async function saveNote(page: Page, name: "Save credit note" | "Save debit note", reason: string) {
  await page.locator("#reason").fill(reason);
  const save = page.getByRole("button", { name, exact: true });
  await expect(save).toBeEnabled({ timeout: 15_000 });
  await save.click();
  await expect(page).toHaveURL(/\/notes\/[^/]+$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(CN|DN)\//, { timeout: 20_000 });
  return (await page.getByRole("heading", { level: 1 }).innerText()).trim();
}

test("sell, get paid, return 2 good and 1 damaged: stock, balance and statement; then cancel the note", async ({ page }) => {
  await signIn(page, "OWNER");
  const s = await sold(page);

  await page.goto(`/payments/new?direction=received&contact=${s.contactId}&document=${s.url.split("/").pop()}`);
  const receipt = page.getByRole("button", { name: "Save receipt", exact: true });
  await expect(receipt).toBeEnabled({ timeout: 15_000 });
  await receipt.click();
  await expect(page).toHaveURL(/\/payments\/(?!new)[a-z0-9]+$/, { timeout: 20_000 });

  await openReturn(page, s.url);
  await page.getByLabel(`Good, ${s.item}`).fill("9");
  await expect(see(page, "Only 5 left on this invoice.")).toBeVisible({ timeout: 15_000 });
  await page.getByLabel(`Good, ${s.item}`).fill("2");
  await page.getByLabel(`Damaged, ${s.item}`).fill("1");
  await expect(page.getByLabel(`No goods, ${s.item}`)).toBeDisabled();
  await expect(see(page, "354.00")).toBeVisible({ timeout: 15_000 });
  await expect(see(page, "Customer credit")).toBeVisible();
  await expect(see(page, "2 Piece")).toBeVisible();
  await shots(page, "return-form");
  const note = await saveNote(page, "Save credit note", "Three came back");
  await expect(see(page, `${note} saved.`)).toBeVisible();
  await expect(see(page, "Not used yet")).toBeVisible();
  await shots(page, "note-view");
  const noteUrl = new URL(page.url()).pathname;
  expect(await stockOf(page, s.item)).toBe("7");

  await onHandRow(page, s.item);
  await page.getByRole("link", { name: s.item }).first().click();
  // The dev server can take over 20 s to answer this click in a full run.
  await expect(page).toHaveURL(/\/stock\/[a-z0-9]+$/, { timeout: 60_000 });
  await expect(page.getByRole("link", { name: `Return ${note}` })).toHaveAttribute("href", noteUrl);

  await page.goto(s.url);
  await expect(see(page, "3 returned")).toBeVisible();
  await expect(see(page, `This invoice has ${note}, so it can't be edited or cancelled. Cancel the note first.`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel invoice", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: note })).toBeVisible();
  await shots(page, "invoice-with-note");

  await page.goto(`/contacts/${s.contactId}`);
  await expect(see(page, "Credit notes not used")).toBeVisible();
  await page.getByRole("link", { name: "₹354.00" }).click();
  await expect(page).toHaveURL(/\/notes\?customer=/);
  await expect(page.getByRole("row").filter({ hasText: note })).toContainText("354.00");
  await shots(page, "notes-list");

  await page.goto(`/reports/statement/${s.contactId}?side=RECEIVABLE`);
  await expect(page.getByRole("row").filter({ hasText: note })).toContainText("Credit note");
  await expect(see(page, "not yet matched")).toBeVisible();

  await page.goto(`${noteUrl}/print`);
  await expect(see(page, new RegExp(`Against invoice ${s.number} dated`))).toBeVisible();
  await expect(see(page, "Reason: Three came back")).toBeVisible();
  await shots(page, "note-print");

  await page.goto(noteUrl);
  await page.getByRole("button", { name: "Cancel note", exact: true }).click();
  await dialog(page).locator("#cancel-reason").fill("Made by mistake");
  const confirm = dialog(page).getByRole("button", { name: "Cancel note", exact: true });
  await expect(confirm).toBeEnabled({ timeout: 15_000 });
  await confirm.click();
  await expect(see(page, `${note} cancelled.`)).toBeVisible({ timeout: 20_000 });
  await expect(see(page, /Cancelled on .*Made by mistake/)).toBeVisible();
  expect(await stockOf(page, s.item)).toBe("5");
});

test("a debit note raises what is due; staff can read notes but not make them", async ({ page }) => {
  await signIn(page, "OWNER");
  const s = await sold(page);

  await openReturn(page, s.url);
  await page.getByRole("radio", { name: "We charged too little" }).check();
  await page.getByLabel(`Add, ${s.item}`).fill("50");
  await expect(see(page, "₹590.00 → ₹649.00")).toBeVisible({ timeout: 15_000 });
  const note = await saveNote(page, "Save debit note", "Price was short");
  const noteUrl = new URL(page.url()).pathname;
  await page.goto(s.url);
  await expect(see(page, "Debit notes")).toBeVisible();
  await expect(see(page, "₹649.00")).toBeVisible();
  await page.goto("/notes?kind=SALE_DEBIT");
  await expect(page.getByRole("row").filter({ hasText: note })).toContainText("59.00");

  await signIn(page, "STAFF");
  await page.goto(s.url);
  await expect(see(page, `This invoice has ${note}, so it can't be edited.`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Return or correct", exact: true })).toHaveCount(0);
  await page.goto(`${s.url}/return`);
  await expect(page).toHaveURL(new RegExp(`${s.url}$`));
  await page.goto(noteUrl);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(note);
  await expect(page.getByRole("button", { name: "Cancel note", exact: true })).toHaveCount(0);
});
