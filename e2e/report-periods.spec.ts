import { expect, test } from "@playwright/test";
import { prettyDate } from "../src/frontend/components/moppo/date-parse";
import { signIn } from "./helpers";

// Today / This month / Last month / This year on the reports: they fill From and To and light up.
test("report period buttons set the dates", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "OWNER");
  await page.goto("/reports/sales-register");
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  const from = page.getByLabel("From", { exact: true });
  const to = page.getByLabel("To", { exact: true });
  // The default is the financial year so far.
  await expect(tab("This year")).toHaveAttribute("aria-selected", "true");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const [y, m] = today.split("-").map(Number);
  const day = (year: number, month: number, d: number) => new Date(Date.UTC(year, month - 1, d)).toISOString().slice(0, 10);

  for (const [name, start, end] of [
    ["Today", today, today],
    ["This month", day(y, m, 1), today],
    ["Last month", day(y, m - 1, 1), day(y, m, 0)],
    ["This year", day(m >= 4 ? y : y - 1, 4, 1), today],
  ]) {
    await tab(name).click();
    await expect(page).toHaveURL(new RegExp(`from=${start}&to=${end}`));
    await expect(tab(name)).toHaveAttribute("aria-selected", "true");
    await expect(from).toHaveValue(prettyDate(start));
    await expect(to).toHaveValue(prettyDate(end));
  }

  // Typed dates that match no button leave all of them off.
  await from.fill(day(y, m - 2, 2));
  await expect(page.getByRole("tab", { selected: true })).toHaveCount(0);
  // Stock has no period, so no buttons.
  await page.goto("/reports/stock?tab=valuation");
  await expect(tab("Valuation")).toBeVisible();
  await expect(tab("Last month")).toHaveCount(0);
});
