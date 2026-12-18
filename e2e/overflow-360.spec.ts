import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

// Flow 6: at 360px wide, no page scrolls sideways.
test.use({ viewport: { width: 360, height: 740 } });

async function expectNoHorizontalOverflow(page: import("@playwright/test").Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll, `horizontal overflow on ${path}`).toBeLessThanOrEqual(client);
}

test.setTimeout(180_000);

test("login, items, purchases and production fit 360px with no sideways scroll", async ({ page }) => {
  await page.context().clearCookies();
  await expectNoHorizontalOverflow(page, "/login");

  await signIn(page, "OWNER");
  await expectNoHorizontalOverflow(page, "/items");
  await expectNoHorizontalOverflow(page, "/purchases");
  await expectNoHorizontalOverflow(page, "/production/orders");
  await expectNoHorizontalOverflow(page, "/production/recipes");
});
