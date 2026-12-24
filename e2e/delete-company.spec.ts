import { expect, test, type Page } from "@playwright/test";
import { createItem, tag } from "./helpers";

// T12: delete company and undo. The company is signed up here, never a seeded one.
test.setTimeout(100_000);
test.use({ viewport: { width: 1280, height: 800 } });

const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');

test("an owner deletes the company and restores it", async ({ page, browser }) => {
  const t = tag();
  const company = `QA Delete ${t}`;
  const email = `qa-del-${t.toLowerCase()}@e2e.moppo.test`;
  const password = `Qa-${t}-pass1`;
  const signInHere = async (p: Page) => {
    await p.goto("/login");
    await p.locator("#email").fill(email);
    await p.locator("#password").fill(password);
    await p.getByRole("button", { name: "Sign in", exact: true }).click();
  };

  await page.goto("/signup");
  await page.locator("#name").fill("QA Owner");
  await page.locator("#companyName").fill(company);
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page).not.toHaveURL(/\/signup/, { timeout: 30_000 });
  if (page.url().includes("/login")) await signInHere(page);
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });

  const item = `QA Kept Item ${t}`;
  await createItem(page, { name: item, sku: `QA-K-${t}`, type: "Raw material", unit: "Piece", gst: "18" });
  await expect(page).toHaveURL(/\/items\/(?!new$)[a-z0-9]+$/);
  const itemUrl = page.url();

  const contact = `QA Kept Contact ${t}`;
  await page.goto("/contacts/new");
  await page.locator("#name").fill(contact);
  await page.getByRole("button", { name: /^(Add|Save) contact$/ }).click();
  await expect(page).toHaveURL(/\/contacts\/(?!new$)[a-z0-9]+$/);
  const contactUrl = page.url();

  // A second signed-in session, which the delete must end.
  const other = await (await browser.newContext()).newPage();
  await signInHere(other);
  await expect(other).toHaveURL(/\/dashboard/, { timeout: 30_000 });

  await page.goto("/settings/company");
  await page.getByRole("button", { name: "Delete company", exact: true }).click();
  const confirm = dialog(page).getByRole("button", { name: "Delete company", exact: true });
  await expect(confirm).toBeDisabled();
  await page.locator("#confirm-name").fill(company.toLowerCase());
  await expect(confirm).toBeDisabled();
  await dialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog(page)).toBeHidden();

  await page.getByRole("button", { name: "Delete company", exact: true }).click();
  await page.locator("#confirm-name").fill(` ${company} `);
  await confirm.click();
  await expect(page.getByText(/Company deleted\. To undo, sign in as an owner by /)).toBeVisible({ timeout: 30_000 });
  expect(page.url()).not.toContain("QA");

  await other.goto("/items");
  await expect(other).toHaveURL(/\/(login|restore)/);

  await signInHere(page);
  await expect(page).toHaveURL(/\/restore/, { timeout: 30_000 });
  await expect(page.getByText(company)).toBeVisible();
  await page.getByRole("button", { name: "Restore company", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
  await page.goto(itemUrl);
  await expect(page.getByText(item).first()).toBeVisible();
  await page.goto(contactUrl);
  await expect(page.getByRole("heading", { name: contact })).toBeVisible();
  await other.context().close();
});
