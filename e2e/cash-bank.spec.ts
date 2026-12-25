import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { pickSearch, signIn, tag } from "./helpers";

// Batch 9: cash and bank. The spec works on its own two accounts, so other specs' money doesn't move its balances.
// E2E_SHOTS=<folder> also saves light and dark screenshots.
test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

const t = tag();
const CASH = `QA Till ${t}`;
const BANK = `QA Bank ${t}`;
const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
const account = (page: Page, name: string) => page.locator(`[data-account="${name}"]`);
const row = (page: Page, text: string) => page.getByRole("row").filter({ hasText: text });

async function pick(page: Page, id: string, option: string) {
  await page.locator(`#${id}:visible`).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function save(page: Page, toast: string) {
  await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(toast, { exact: true }).first()).toBeVisible();
  await expect(dialog(page)).toBeHidden();
}

async function addAccount(page: Page, kind: "Cash" | "Bank", name: string, opening: string) {
  await page.getByRole("button", { name: "More account actions" }).click();
  await page.getByRole("menuitem", { name: "Add account" }).click();
  await dialog(page).getByRole("tab", { name: kind, exact: true }).click();
  await page.locator("#account-name").fill(name);
  if (kind === "Bank") {
    await page.locator("#account-bank").fill("QA State Bank");
    await page.locator("#account-number").fill("000111222333");
    await page.locator("#account-ifsc").fill("sbin0001234");
  }
  await page.locator("#opening-amount").fill(opening);
  await page.locator("#opening-date").fill("2026-12-01");
  await save(page, "Account added.");
  await expect(account(page, name)).toBeVisible();
}

async function shots(page: Page, name: string) {
  const dir = process.env.E2E_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${dir}/${name}-${colorScheme}.png`, fullPage: true });
  }
}

test("accounts, money out, a transfer and a cancelled entry move the right balances", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/cash-bank");
  await expect(page.getByRole("heading", { name: "Cash and bank", level: 1 })).toBeVisible({ timeout: 40_000 });
  // A real company starts with "Cash" and "Bank"; the seeded QA company may not have them.
  for (const kind of ["Cash", "Bank"] as const) if (!(await account(page, kind).count())) await addAccount(page, kind, kind, "0");
  await addAccount(page, "Cash", CASH, "1000");
  await addAccount(page, "Bank", BANK, "-500");
  await expect(account(page, CASH)).toContainText("₹1,000.00");
  await expect(account(page, BANK)).toContainText("ending 2333");
  await expect(account(page, BANK)).toContainText("₹-500.00");

  await account(page, CASH).getByRole("link", { name: `${CASH} day book` }).click();
  await expect(page.getByRole("heading", { name: `${CASH} day book` })).toBeVisible();
  await expect(page.getByText("No money moved in these dates.")).toBeVisible();

  await page.getByRole("button", { name: "Money in or out", exact: true }).click();
  await page.locator("#entry-amount").fill("1200");
  await pick(page, "entry-category", "Rent");
  await page.locator("#entry-note").fill("Shed rent");
  await expect(dialog(page).getByText(`${CASH} goes below zero. Check for a missing entry.`)).toBeVisible();
  await page.locator("#entry-amount").fill("300");
  await expect(dialog(page)).toContainText("₹1,000.00 → ₹700.00");
  await save(page, "Saved.");
  await expect(row(page, "Shed rent")).toContainText("₹300.00");
  await expect(row(page, "Shed rent")).toContainText("₹700.00");

  await page.getByRole("button", { name: "Transfer", exact: true }).click();
  await pick(page, "entry-to", BANK);
  await page.locator("#entry-amount").fill("200");
  await save(page, "Transfer saved.");
  await expect(row(page, `To ${BANK}`)).toContainText("₹500.00");
  await expect(account(page, BANK)).toContainText("₹-300.00");
  await shots(page, "cash-bank");

  await page.getByRole("button", { name: "Actions for Rent" }).click();
  await page.getByRole("menuitem", { name: "Cancel entry" }).click();
  await page.locator("#entry-cancel-reason").fill("Entered twice");
  await dialog(page).getByRole("button", { name: "Cancel entry", exact: true }).click();
  await expect(page.getByText("Entry cancelled.")).toBeVisible();
  await expect(row(page, "Shed rent")).toHaveCount(0);
  await expect(account(page, CASH)).toContainText("₹800.00");

  // "Show cancelled" lists the cancelled entry again, without moving a balance.
  await page.getByRole("checkbox", { name: "Show cancelled" }).click();
  await expect(row(page, "Shed rent")).toContainText("Cancelled, not counted.");
  await expect(page.getByRole("button", { name: "Actions for Rent" })).toHaveCount(0);
  await expect(row(page, `To ${BANK}`)).toContainText("₹800.00");
});

test("a receipt goes into the chosen account and can be moved to another", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/payments/new?direction=received");
  await pickSearch(page, page.locator("#contactId:visible"), "QA Customer", "QA Customer");
  await page.locator("#amount:visible").fill("150");
  await expect(page.locator("#accountId")).toContainText("Cash");
  await pick(page, "accountId", CASH);
  // A new mode picks that mode's usual account again.
  await pick(page, "mode", "Bank transfer");
  await expect(page.locator("#accountId")).not.toContainText(CASH);
  await pick(page, "accountId", BANK);
  const button = page.getByRole("button", { name: "Save receipt", exact: true });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page).toHaveURL(/\/payments\/(?!new)[a-z0-9]+$/);
  const number = (await page.getByRole("heading", { name: /^RCT\// }).innerText()).trim();
  await expect(page.getByText("Received in")).toBeVisible();
  await expect(page.getByText(BANK, { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Change account", exact: true }).click();
  await pick(page, "change-account", CASH);
  await save(page, "Account changed.");
  await expect(page.getByText(CASH, { exact: true })).toBeVisible();

  await page.goto("/cash-bank");
  await expect(account(page, CASH)).toContainText("₹950.00");
  await expect(account(page, BANK)).toContainText("₹-300.00");
  await account(page, CASH).getByRole("link", { name: `${CASH} day book` }).click();
  await row(page, number).getByRole("link", { name: number }).click();
  await expect(page.getByRole("heading", { name: number })).toBeVisible();

  await page.goto("/payments?noAccount=1");
  await expect(page.getByRole("button", { name: "Remove filter: No account" })).toBeVisible();
});

test("the dashboard card opens the page, accounts archive, and staff have no page", async ({ page }) => {
  await signIn(page, "OWNER");
  const card = page.getByRole("region", { name: "Cash and bank" });
  await expect(card).toBeVisible({ timeout: 40_000 });
  await shots(page, "cash-dashboard");
  await card.getByRole("link", { name: "Open Cash and bank" }).click();
  await expect(page).toHaveURL(/\/cash-bank/);
  for (const name of [CASH, BANK]) {
    await page.getByRole("button", { name: `Actions for ${name}` }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    await expect(page.getByText(`${name} archived.`)).toBeVisible();
    await expect(account(page, name)).toHaveCount(0);
  }

  await signIn(page, "STAFF");
  await expect(page.getByRole("heading", { name: "My invoices", exact: true })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("region", { name: "Cash and bank" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Cash and bank" })).toHaveCount(0);
  await page.goto("/cash-bank");
  await expect(page).toHaveURL(/\/dashboard/);
});
