import { expect, test } from "@playwright/test";
import { createItem, signIn, tag } from "./helpers";

// Flow 1: the owner creates an item and it shows up in the item list.
test.setTimeout(180_000);

test("the owner creates an item", async ({ page }) => {
  const t = tag();
  const name = `QA Item ${t}`;
  await signIn(page, "OWNER");
  await createItem(page, { name, sku: `QA-ITEM-${t}`, type: "Raw material", unit: "Piece", gst: "18" });
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await page.goto("/items");
  await expect(page.getByText(name).first()).toBeVisible();
});
