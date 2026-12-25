import { expect, test, type Page } from "@playwright/test";
import { createItem, openingStock, pickSearch, signIn, tag } from "./helpers";

// Lists, saves and settings, in the browser. E2E_SHOTS=<folder> also saves light and dark screenshots.
test.setTimeout(180_000);

async function shots(page: Page, name: string) {
  const dir = process.env.E2E_SHOTS;
  if (!dir) return;
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: `${dir}/${name}-${colorScheme}.png` });
  }
}

test("dashboard: 'Not known yet' does not sit on its note, and a refused date range says so", async ({ page }) => {
  await signIn(page, "OWNER");
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const unknown = page.getByText("Not known yet", { exact: true });
    // Only while no invoice in the period has a cost.
    if (await unknown.count()) {
      const figure = (await unknown.boundingBox())!;
      const note = (await page.getByText("Shows after your next invoice with a cost").boundingBox())!;
      expect(figure.y + figure.height).toBeLessThanOrEqual(note.y + 1);
      await shots(page, `gross-profit-${width}`);
    }
  }
  await page.goto("/dashboard?from=2026-12-25&to=2026-12-01");
  await expect(page.getByRole("alert").filter({ hasText: "isn't valid" })).toBeVisible();
  await page.goto("/dashboard?range=month");
  await expect(page.getByRole("tab", { name: "This month", exact: true })).toBeVisible();
  await expect(page.getByText("isn't valid")).toHaveCount(0);
});

test("opening stock has a way back, and Sales has an Overdue filter", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/stock/opening");
  await shots(page, "opening-stock");
  await page.getByRole("button", { name: "Back to Stock" }).or(page.getByRole("link", { name: "Back to Stock" })).click();
  await expect(page).toHaveURL(/\/stock$/);

  await page.goto("/sales");
  const overdue = page.getByRole("button", { name: "Overdue", exact: true });
  await overdue.click();
  await expect(page).toHaveURL(/due=overdue/);
  await page.getByRole("button", { name: "Remove filter: Overdue" }).click();
  await expect(page).not.toHaveURL(/due=/);
});

test("narrow sidebar is remembered; a password link says who is signed in", async ({ page }) => {
  await signIn(page, "OWNER");
  const sidebar = page.locator('[data-slot="sidebar"][data-state]');
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await expect(sidebar).toHaveAttribute("data-state", "collapsed");
  await page.reload();
  await expect(sidebar).toHaveAttribute("data-state", "collapsed");

  await page.goto("/set-password#not-a-real-token");
  await expect(page.getByRole("heading", { name: /You're signed in as / })).toBeVisible();
  await page.goto("/login");
  await expect(page).toHaveURL(/\/dashboard/);
});

test("a lost save keeps the form, and the message covers no button", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/contacts/new");
  const name = `QA Lost ${tag()}`;
  await page.locator("#name:visible").fill(name);
  await page.route("**/contacts/new", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  const add = page.getByRole("button", { name: "Add contact", exact: true });
  await add.click();
  const toast = page.locator("[data-sonner-toast]");
  await expect(toast).toContainText("Not saved. Try again.");
  await expect(page.locator("#name:visible")).toHaveValue(name);
  await page.waitForTimeout(500); // the toast slides in
  await shots(page, "not-saved");
  const t = (await toast.boundingBox())!;
  for (const button of await page.locator("button:visible, a[data-slot=button]:visible").all()) {
    if (await button.evaluate((el) => !!el.closest("[data-sonner-toaster]"))) continue;
    const b = (await button.boundingBox())!;
    const overlap = b.x < t.x + t.width && t.x < b.x + b.width && b.y < t.y + t.height && t.y < b.y + b.height;
    expect(overlap, `toast covers ${await button.innerText()}`).toBe(false);
  }
});

test("a hidden custom field has its row and can be shown again", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/settings/custom-fields");
  const label = `QA Hide ${tag()}`;
  await page.getByRole("button", { name: "Add field" }).first().click();
  await page.locator("#field-label").fill(label);
  await page.getByRole("dialog").getByRole("button", { name: "Add field" }).click();
  await expect(page.getByText("Field added.")).toBeVisible();
  await page.getByRole("button", { name: `Actions for ${label}` }).click();
  await page.getByRole("menuitem", { name: "Hide" }).click();
  await page.getByRole("button", { name: /Hidden fields/ }).click();
  await page.getByRole("button", { name: `Actions for ${label}` }).click();
  await page.getByRole("menuitem", { name: "Show" }).click();
  await expect(page.getByRole("button", { name: /Hidden fields/ })).toHaveCount(0);
  // Leave the shared company as it was.
  await page.getByRole("button", { name: `Actions for ${label}` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete field" }).click();
  await expect(page.getByText("Field deleted.")).toBeVisible();
});

const daysAgo = (n: number) => new Date(Date.now() + 5.5 * 3_600_000 - n * 86_400_000).toISOString().slice(0, 10);

async function draftFor(page: Page, item: string, invoiced: string) {
  await page.goto("/sales/new");
  await pickSearch(page, page.locator("#contactId:visible"), "QA Customer", "QA Customer");
  await page.locator("#invoiceDate").fill(invoiced);
  await page.locator("#dueDate").fill(invoiced);
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("1");
  await expect(page.getByText("118.00").locator("visible=true").first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/(?!new$)[a-z0-9]+$/, { timeout: 30_000 });
  return new URL(page.url()).pathname;
}

test("sales shows paid state and lateness; discarded drafts have their own tab; a closed month says why", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = `QA Late ${tag()}`;
  await createItem(page, { name: item, sku: item.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price: "100" });
  await openingStock(page, [{ name: item, qty: "5", cost: "40" }]);

  // Overdue, but inside an open GST month (the last month closes after the 10th).
  const day = Number(daysAgo(0).slice(8));
  const href = await draftFor(page, item, daysAgo(day > 10 ? Math.min(5, day - 1) : 5));
  await page.getByRole("button", { name: "Issue invoice", exact: true }).click();
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: "Issue invoice", exact: true }).click();
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeVisible({ timeout: 30_000 });
  const number = (await page.getByRole("heading", { level: 1 }).innerText()).trim();
  const row = page.getByRole("row").filter({ hasText: number });

  await page.goto(`/sales?q=${encodeURIComponent(number)}`);
  await expect(row).toContainText("Unpaid");
  await page.getByRole("combobox", { name: "Payment" }).click();
  await page.getByRole("option", { name: "Paid", exact: true }).click();
  await expect(page).toHaveURL(/payment=paid/);
  await expect(page.getByText("No invoices match these filters.")).toBeVisible();

  await page.goto(`/sales?q=${encodeURIComponent(number)}&due=overdue`);
  await expect(page.getByRole("columnheader", { name: "Phone" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Days late" })).toBeVisible();
  await expect(row).toContainText("Overdue");
  await shots(page, "sales-overdue");

  // Two months back is always closed.
  const old = await draftFor(page, item, daysAgo(70));
  await expect(page.getByText(/GST month closed on 10 /)).toBeVisible();
  await shots(page, "closed-month");
  await page.getByRole("button", { name: "Discard draft", exact: true }).click();
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: /Discard/ }).click();
  await expect(page.getByText(/discarded/i).first()).toBeVisible({ timeout: 20_000 });
  await page.goto(`/sales?q=${encodeURIComponent(number)}`);
  await expect(page.locator(`a[href="${href}"]`).first()).toBeVisible();
  // Other specs fill page 1, so narrow the list to the old draft's date.
  await page.goto(`/sales?from=${daysAgo(70)}&to=${daysAgo(70)}`);
  await expect(page.locator(`a[href="${old}"]`)).toHaveCount(0);
  await page.getByRole("tab", { name: "Discarded", exact: true }).click();
  await expect(page.locator(`a[href="${old}"]`).first()).toBeAttached();
  await shots(page, "sales-discarded");
  for (const path of ["/purchases", "/production/orders"]) {
    await page.goto(path);
    await page.getByRole("tab", { name: "Discarded", exact: true }).click();
    await expect(page).toHaveURL(/status=DISCARDED/);
  }
});

test("current GST rates are offered, and the owner has 'GST filed up to'", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/items/new");
  await expect(page.getByRole("button", { name: "40%", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "12%", exact: true })).toHaveCount(0);
  await page.locator("#taxRate").fill("12");
  await expect(page.getByText("GST 12% mostly ended on 22 Sep 2025. Check the rate.")).toBeVisible();
  await page.goto("/settings/company");
  await expect(page.locator("#gstFiledUpTo")).toBeVisible();
  await shots(page, "company-gst");
});
