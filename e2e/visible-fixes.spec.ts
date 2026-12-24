import { expect, test, type Page } from "@playwright/test";
import { signIn, tag } from "./helpers";

// FIX_PLAN batch 2, screen side. E2E_SHOTS=<folder> also saves light and dark screenshots.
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
