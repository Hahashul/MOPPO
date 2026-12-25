import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { createItem, pickSearch, signIn, tag } from "./helpers";

// Batch 12: a quotation, its print copy, and one draft invoice from it.
test.setTimeout(240_000);

test("quotation: save, mark sent, print, make one draft invoice", async ({ page }) => {
  await signIn(page, "OWNER");
  const item = `QA Quote ${tag()}`;
  await createItem(page, { name: item, sku: item.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price: "100" });

  await page.goto("/quotations/new");
  await pickSearch(page, page.locator("#contactId:visible"), "QA Customer", "QA Customer");
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("3");
  await expect(page.getByText("354.00").locator("visible=true").first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Save quotation", exact: true }).click();
  await expect(page.getByText("Quotation saved.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: /^QT\// })).toBeVisible({ timeout: 30_000 });
  const number = await page.getByRole("heading", { name: /^QT\// }).innerText();
  const url = page.url();

  await page.getByRole("button", { name: "Mark sent", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mark sent", exact: true })).toBeHidden({ timeout: 20_000 });

  await page.goto(`${url}/print`);
  await expect(page.getByText("Quotation, not a tax invoice")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("354.00").first()).toBeVisible();
  const shots = process.env.E2E_SHOTS;
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/quotation-print.png`, fullPage: true });
  }

  // A second press on Make invoice: the button is off while the first runs.
  await page.goto(url);
  const make = page.getByRole("button", { name: "Make invoice", exact: true });
  await make.dblclick();
  await expect(page).toHaveURL(/\/sales\/[a-z0-9]+$/, { timeout: 30_000 });
  await expect(page.getByText("Draft invoice").first()).toBeVisible({ timeout: 20_000 });

  await page.goto(url);
  await expect(page.getByText("A draft invoice")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Accepted").first()).toBeVisible();
  await expect(make).toBeHidden();
  if (shots) await page.screenshot({ path: `${shots}/quotation-view.png`, fullPage: true });

  await page.goto(`/quotations?q=${encodeURIComponent(number)}`);
  await expect(page.getByText(number).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("1 quotation", { exact: true })).toBeVisible();
});
