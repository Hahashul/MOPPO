import { expect, test, type Page } from "@playwright/test";
import { holdPageData, signIn } from "./helpers";

// A change on the same page shows skeletons over the data while it reloads; the controls stay.
// E2E_SHOTS=<folder> also saves light and dark screenshots of each loading state.
test.setTimeout(180_000);

const skeletons = (page: Page) => page.locator('[data-slot="skeleton"]:visible');
const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

async function shots(page: Page, name: string) {
  const dir = process.env.E2E_SHOTS;
  if (!dir) return;
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: `${dir}/${name}-${colorScheme}.png` });
  }
}

test("dashboard: period and Money/Work show skeleton cards", async ({ page }) => {
  await signIn(page, "OWNER");
  await expect(tab(page, "Last month")).toBeVisible();
  await expect(skeletons(page)).toHaveCount(0);

  let release = await holdPageData(page);
  await tab(page, "Last month").click();
  await expect(skeletons(page).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sales", exact: true })).toBeHidden();
  // "As of today" cards don't depend on the dates.
  await expect(page.getByRole("heading", { name: "Overdue", exact: true })).toBeVisible();
  await expect(tab(page, "Today")).toBeEnabled();
  await shots(page, "dashboard-period");
  release();
  await expect(page).toHaveURL(/range=last-month/);
  await expect(skeletons(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Sales", exact: true })).toBeVisible();

  await page.unrouteAll({ behavior: "wait" });
  release = await holdPageData(page);
  await tab(page, "Work").click();
  await expect(skeletons(page).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sales", exact: true })).toBeHidden();
  await shots(page, "dashboard-work");
  release();
  await expect(page).toHaveURL(/view=work/);
  await expect(skeletons(page)).toHaveCount(0);
});

test("report: a period button shows a skeleton under the filters", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/reports/sales-register");
  await expect(tab(page, "This year")).toHaveAttribute("aria-selected", "true");
  await expect(skeletons(page)).toHaveCount(0);

  const release = await holdPageData(page);
  await tab(page, "Today").click();
  await expect(skeletons(page).first()).toBeVisible();
  await expect(tab(page, "This month")).toBeVisible();
  await expect(page.getByLabel("From", { exact: true })).toBeEditable();
  await shots(page, "report");
  release();
  await expect(page).toHaveURL(/from=/);
  await expect(skeletons(page)).toHaveCount(0);
});

test("list: a status tab shows a skeleton; typing in search does not", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/sales");
  const search = page.getByRole("searchbox", { name: "Search number or customer" });
  await expect(search).toBeVisible();

  let release = await holdPageData(page);
  await tab(page, "Draft").click();
  await expect(skeletons(page).first()).toBeVisible();
  await expect(search).toBeEditable();
  await shots(page, "list");
  release();
  await expect(page).toHaveURL(/status=DRAFT/);
  await expect(skeletons(page)).toHaveCount(0);

  await page.unrouteAll({ behavior: "wait" });
  release = await holdPageData(page);
  await search.fill("zzz");
  // The spinner's flag is up (the request is on its way), the rows stay.
  await expect(page.locator("[data-pending]")).toBeVisible();
  await expect(skeletons(page)).toHaveCount(0);
  release();
  await expect(page).toHaveURL(/q=zzz/);
});
