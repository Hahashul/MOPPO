import { expect, test, type Page } from "@playwright/test";
import { createItem, openingStock, pickSearch, signIn, tag } from "./helpers";

// T13: each role's dashboard on real data, and the filtered lists its cards open.
// E2E_SHOTS=<folder> also saves light and dark desktop screenshots of each role.
test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

const OWNER = ["Overdue", "Sales", "Collected", "Gross profit", "Sales and collections", "Top customers", "To receive and to pay", "Stock value"];
const ADMIN = ["Overdue", "Bills to pay", "Draft invoices", "Sales and collections", "Low stock", "Invoices to chase"];
const STAFF = ["My invoices", "My drafts", "My recent invoices", "Low stock"];
const ALL = [...new Set([...OWNER, ...ADMIN, ...STAFF])];

const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
/** The card link; its name starts with the card's title and period. */
const card = (page: Page, title: string) => page.getByRole("link", { name: new RegExp(`^${title}, `) });
const chip = (page: Page, label: string) => page.getByRole("button", { name: `Remove filter: ${label}`, exact: true });

async function dashboard(page: Page, shows: string[]) {
  for (const name of shows) await expect(heading(page, name), name).toBeVisible({ timeout: 40_000 });
  // Orders to finish is shown only once the business has a recipe or an open order.
  for (const name of ALL.filter((n) => !shows.includes(n))) await expect(heading(page, name), name).toHaveCount(0);
  await expect(page.getByText("Couldn't load this.")).toHaveCount(0);
  await expect(page.getByText("Sample figures")).toHaveCount(0);
}

async function shots(page: Page, who: string) {
  const dir = process.env.E2E_SHOTS;
  if (!dir) return;
  for (const colorScheme of ["light", "dark"] as const) {
    for (const width of [1440, 1280]) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/dashboard");
      await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible({ timeout: 40_000 });
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1_500); // charts and figures finish drawing
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      expect(sideways, `sideways scroll, ${who} ${width}`).toBe(false);
      await page.screenshot({ path: `${dir}/${who}-${colorScheme}-${width}.png`, fullPage: true });
    }
  }
}

test("owner: money cards, work view, dates and the overdue list", async ({ page }) => {
  await signIn(page, "OWNER");
  // One issued invoice, so the company is past its "Start here" page even when this spec runs alone.
  const item = `QA Dash ${tag()}`;
  await createItem(page, { name: item, sku: item.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price: "100" });
  await openingStock(page, [{ name: item, qty: "10", cost: "40" }]);
  await page.goto("/sales/new");
  await pickSearch(page, page.locator("#contactId:visible"), "QA Customer", "QA Customer");
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
  await page.locator('[role="dialog"], [role="alertdialog"]').getByRole("button", { name: "Issue invoice", exact: true }).click();
  await expect(page.getByText(/Invoice .* issued\./)).toBeVisible();

  await page.goto("/dashboard");
  await dashboard(page, OWNER);
  await expect(card(page, "Sales")).toHaveAttribute("href", /^\/reports\/sales-register\?from=/);

  await page.getByRole("button", { name: "Last month", exact: true }).click();
  await expect(page).toHaveURL(/range=last-month/);
  await expect(page.getByText("Chosen dates").first()).toBeVisible();

  await page.getByRole("button", { name: "Work", exact: true }).click();
  await expect(page).toHaveURL(/view=work/);
  await dashboard(page, ADMIN);

  await card(page, "Overdue").click();
  await expect(page).toHaveURL(/\/sales\?due=overdue/);
  await chip(page, "Overdue").click();
  await expect(page).toHaveURL(/\/sales$/);
  await shots(page, "owner");
});

test("admin: work cards and the bills due list", async ({ page }) => {
  await signIn(page, "ADMIN");
  await dashboard(page, ADMIN);
  await expect(page.getByRole("button", { name: "Work", exact: true })).toHaveCount(0);
  await card(page, "Bills to pay").click();
  await expect(page).toHaveURL(/\/purchases\?due=week/);
  await chip(page, "Due in 7 days").click();
  await expect(page).toHaveURL(/\/purchases$/);
  await shots(page, "admin");
});

test("staff: own cards only, no money of the company, and only-mine lists", async ({ page }) => {
  await signIn(page, "STAFF");
  // The owner's view in the address changes nothing for staff.
  await page.goto("/dashboard?view=work");
  await dashboard(page, STAFF);
  await expect(page.locator("main")).not.toContainText(/gross profit|margin|cost|QA Supplier/i);
  await card(page, "My drafts").click();
  await expect(page).toHaveURL(/\/sales\?mine=1&status=DRAFT/);
  await chip(page, "Only mine").click();
  await expect(page).toHaveURL(/\/sales\?status=DRAFT/);
  await shots(page, "staff");
});
