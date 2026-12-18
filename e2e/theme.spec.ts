import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

test.setTimeout(180_000);

// Records whether <html> already had the dark class when the document finished parsing.
async function trackFirstTheme(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      (window as unknown as { __darkAtParse: boolean }).__darkAtParse = document.documentElement.classList.contains("dark");
    });
  });
}

test("theme choice is kept after reload and dark is there from the first paint", async ({ page }) => {
  await trackFirstTheme(page);
  await signIn(page, "OWNER");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Theme" }).click();
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  expect((await page.context().cookies()).find((c) => c.name === "moppo_theme")?.value).toBe("dark");

  await page.reload();
  expect(await page.evaluate(() => (window as unknown as { __darkAtParse: boolean }).__darkAtParse)).toBe(true);
  await expect(page.locator("html")).toHaveClass(/dark/);

  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Theme" }).click();
  await page.getByRole("menuitemradio", { name: "Light" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.reload();
  expect(await page.evaluate(() => (window as unknown as { __darkAtParse: boolean }).__darkAtParse)).toBe(false);
  await expect(page.locator("html")).not.toHaveClass(/dark/);
});

for (const width of [1068, 1024, 768, 360]) {
  test.describe(`dark at ${width}px`, () => {
    test.use({ viewport: { width, height: 740 }, colorScheme: "dark" });

    test("main screens fit with no sideways scroll", async ({ page }) => {
      // System follows the OS (dark here), so nothing is clicked.
      await page.goto("/login");
      await expect(page.locator("html")).toHaveClass(/dark/);
      await signIn(page, "OWNER");
      for (const path of ["/dashboard", "/contacts", "/items", "/stock", "/stock/opening", "/purchases", "/purchases/new", "/production/orders", "/production/recipes", "/settings/company"]) {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await expect(page.locator("html"), path).toHaveClass(/dark/);
        const { scroll, client } = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          client: document.documentElement.clientWidth,
        }));
        expect(scroll, `horizontal overflow on ${path}`).toBeLessThanOrEqual(client);
      }
    });
  });
}
