import { expect, test } from "@playwright/test";
import { createItem, openingStock, signIn, tag } from "./helpers";

// Line charts for money and stock over time, and the on-hand bar of low stock.
test.describe.configure({ mode: "serial" });

const NAME = `QA Chart Part ${tag()}`;

test("one item's stock is a line of what was in hand; low stock rows have a bar", async ({ page }) => {
  await signIn(page, "OWNER");
  await createItem(page, { name: NAME, sku: `CH-${tag()}`, type: "Raw material", unit: "Piece", gst: "18", reorder: "100" });
  const id = page.url().split("/").pop()!;
  await openingStock(page, [{ name: NAME, qty: "40", cost: "5" }]);

  await page.goto(`/reports/stock?tab=movement&item=${id}`);
  const chart = page.getByRole("img", { name: /^Stock in hand at month end/ });
  await expect(chart.locator(".recharts-line-curve, .recharts-area-curve, .recharts-area-dots circle").first()).toBeAttached();
  await expect(chart.locator(".recharts-bar-rectangle")).toHaveCount(0);

  await page.goto(`/reports/stock?tab=low&q=${encodeURIComponent(NAME)}`);
  await expect(page.getByRole("row", { name: new RegExp(NAME) }).locator('[data-slot="stock-meter"]')).toBeAttached();
});

test("dashboard sales and collections, and the registers by month, have no columns", async ({ page }) => {
  await signIn(page, "OWNER");
  for (const [url, name] of [["/dashboard", /^Sales .* and collections/], ["/reports/sales-register", /^Sales by month/], ["/reports/purchase-register", /^Bills by month/]] as const) {
    await page.goto(url);
    const chart = page.getByRole("img", { name });
    // The QA company may have nothing in the period: then there is no chart at all.
    if (await chart.count()) await expect(chart.locator(".recharts-bar-rectangle")).toHaveCount(0);
  }
});
