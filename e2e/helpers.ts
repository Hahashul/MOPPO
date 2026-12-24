import { expect, type Locator, type Page } from "@playwright/test";

// Shared steps for the browser specs. Every spec makes its own item names with tag(),
// because all specs in one `npm run e2e` run share the same fresh QA company.

export function tag(): string {
  return (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).toUpperCase();
}

export async function signIn(page: Page, who: "OWNER" | "ADMIN" | "STAFF" | "COMP") {
  const email = process.env[`E2E_${who}_EMAIL`]!;
  const password = process.env[`E2E_${who}_PASSWORD`]!;
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
}

// Plain select (Type, Unit): click the trigger by id, then the option by text.
async function pickSelect(page: Page, triggerId: string, option: string) {
  await page.locator(`#${triggerId}:visible`).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

// Search box (item made, part, supplier): type, then click the matching row.
export async function pickSearch(page: Page, input: Locator, text: string, match: string) {
  await input.fill(text);
  await page.locator('[role="option"]', { hasText: match }).first().click();
}

export async function createItem(page: Page, o: { name: string; sku: string; type: string; unit: string; gst: string; price?: string; reorder?: string }) {
  await page.goto("/items/new");
  await page.locator("#name:visible").fill(o.name);
  await pickSelect(page, "kindId", o.type);
  await page.locator("#sku:visible").fill(o.sku);
  await pickSelect(page, "unitId", o.unit);
  await page.locator("#taxRate:visible").fill(o.gst);
  if (o.price) await page.locator("#salePrice:visible").fill(o.price);
  if (o.reorder) await page.locator("#reorderLevel:visible").fill(o.reorder);
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  // The item page, not /new (a bare [a-z0-9]+ would also match "new" and return before the save).
  await expect(page).toHaveURL(/\/items\/(?!new$)[a-z0-9]+$/);
}

// Opening stock for several items in one save.
// Save sends every row typed, so each item is searched for and saved on its own.
export async function openingStock(page: Page, rows: { name: string; qty: string; cost: string }[]) {
  for (const r of rows) {
    // The search is in the address, so the row is there as soon as the page loads.
    // A just-made item can take a moment to show up in the list, so load again until its row is there.
    await expect(async () => {
      await page.goto(`/stock/opening?q=${encodeURIComponent(r.name)}`);
      await expect(page.getByLabel(`Quantity of ${r.name}`, { exact: true })).toBeVisible({ timeout: 4_000 });
    }).toPass({ timeout: 40_000 });
    await page.getByLabel(`Quantity of ${r.name}`, { exact: true }).fill(r.qty);
    await page.getByLabel(`Cost per unit of ${r.name}`, { exact: true }).fill(r.cost);
    await page.getByRole("button", { name: "Save opening stock", exact: true }).click();
    // The page stays on Opening stock after a save; the toast confirms it.
    await expect(page.getByText(/Opening stock saved/)).toBeVisible({ timeout: 20_000 });
  }
}

// The stock row text for one item on the stock page, e.g. "200 Metre".
export async function onHandRow(page: Page, name: string): Promise<string> {
  // Search by name: the list shows 25 a page.
  await page.goto(`/stock?q=${encodeURIComponent(name)}`);
  const row = page.locator('tr, [role="row"]').filter({ hasText: name }).first();
  await expect(row).toBeVisible();
  return (await row.innerText()).replace(/\s+/g, " ");
}

export async function createRecipe(page: Page, output: string, parts: { name: string; qty: string }[]) {
  await page.goto("/production/recipes/new");
  await pickSearch(page, page.locator("#outputItemId"), output, output);
  await page.locator("#outputQuantity").fill("1");
  for (let i = 0; i < parts.length; i++) {
    const n = i + 1;
    if (n > 1) await page.getByRole("button", { name: "Add part", exact: true }).click();
    await pickSearch(page, page.getByLabel(`Part ${n}`, { exact: true }), parts[i].name, parts[i].name);
    await page.getByLabel(`Part ${n} quantity`, { exact: true }).fill(parts[i].qty);
  }
  await page.getByRole("button", { name: "Save recipe", exact: true }).click();
  // A new recipe returns to the recipe list.
  await expect(page.getByText("Recipe added.")).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/production\/recipes$/);
}

// Creates an order for qty of output and completes it. Returns the order URL.
export async function createAndCompleteOrder(page: Page, output: string, qty: string): Promise<string> {
  await page.goto("/production/orders/new");
  await pickSearch(page, page.locator("#outputItemId"), output, output);
  await page.locator("#quantity").fill(qty);
  await page.getByRole("button", { name: "Create order", exact: true }).click();
  // The order page, not /new (a bare [a-z0-9]+ would also match "new").
  await expect(page).toHaveURL(/\/production\/orders\/(?!new$)[a-z0-9]+$/);
  const url = page.url();
  await page.getByRole("button", { name: "Complete order", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Complete order", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  return url;
}

/** Holds every page-data request until the returned function is called, so a reload can be looked at. */
export async function holdPageData(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/*", async (route) => {
    const headers = route.request().headers();
    if (headers.rsc && !headers["next-router-prefetch"]) await gate;
    await route.fallback();
  });
  return release;
}
