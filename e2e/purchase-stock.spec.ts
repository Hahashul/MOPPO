import { expect, test } from "@playwright/test";
import { createItem, onHandRow, pickSearch, signIn, tag } from "./helpers";

// Flow 2: a purchase bill is received, stock goes up, and the GST split shows.
test.setTimeout(180_000);

test("a purchase bill raises stock and shows the GST split", async ({ page }) => {
  const t = tag();
  const wire = `QA Wire ${t}`;
  await signIn(page, "OWNER");
  await createItem(page, { name: wire, sku: `QA-WIRE-${t}`, type: "Raw material", unit: "Metre", gst: "18" });

  await page.goto("/purchases/new");
  await pickSearch(page, page.locator("#supplierId"), "QA Supplier", "QA Supplier");
  await page.locator("#billNo").fill(`BILL-${t}`);
  await page.locator("#billDate").fill("2026-12-18");
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), wire, wire);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("10");
  await page.getByLabel("Line 1 rate", { exact: true }).fill("100");
  await page.getByLabel("Line 1 GST %", { exact: true }).fill("18");

  // Totals show the split: same-state supply splits GST into CGST and SGST.
  await expect(page.getByText("CGST", { exact: false }).first()).toBeVisible();
  await expect(page.getByText("SGST", { exact: false }).first()).toBeVisible();

  await page.getByRole("button", { name: "Receive", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Receive bill", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cancel bill", exact: true })).toBeVisible({ timeout: 30_000 });

  const row = await onHandRow(page, wire);
  expect(row).toContain("10");
});
