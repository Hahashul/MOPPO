import { expect, test } from "@playwright/test";

// Each flow is its own file and uses the QA users made in global-setup (see seed.ts).

test("a wrong password is refused", async ({ page }) => {
  await page.goto("/login");
  await page.locator("#email").fill(process.env.E2E_OWNER_EMAIL!);
  await page.locator("#password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("#login-error")).toHaveText(/Wrong email or password/);
  await expect(page).toHaveURL(/\/login/);
});

test("the owner signs in and reaches the dashboard", async ({ page }) => {
  await page.goto("/login");
  await page.locator("#email").fill(process.env.E2E_OWNER_EMAIL!);
  await page.locator("#password").fill(process.env.E2E_OWNER_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
});
