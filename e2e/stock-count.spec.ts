import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { createItem, onHandRow, openingStock, signIn, tag } from "./helpers";

// Batch 15: a stock count that survives a movement made while counting, the leave warning and the date box.
test.setTimeout(300_000);

test("stock count: review, stock moving while counting, leave warning, date box", async ({ page, context }) => {
  await signIn(page, "OWNER");
  const id = tag();
  const [short, same] = [`QA Count A ${id}`, `QA Count B ${id}`];
  for (const name of [short, same]) {
    await createItem(page, { name, sku: name.toUpperCase().replace(/ /g, "-"), type: "Raw material", unit: "Piece", gst: "18" });
  }
  await openingStock(page, [
    { name: short, qty: "15", cost: "10" },
    { name: same, qty: "9", cost: "10" },
  ]);

  await page.goto("/stock");
  await page.getByRole("link", { name: "Stock count", exact: true }).or(page.getByRole("button", { name: "Stock count", exact: true })).click();
  await expect(page.getByText("Type what is on the shelf. Rows left blank are skipped.")).toBeVisible({ timeout: 30_000 });
  const box = (name: string) => page.getByLabel(`Counted ${name}`, { exact: true });
  const row = (name: string) => page.getByRole("row").filter({ hasText: name });
  await box(short).fill("2.5");
  await expect(row(short).getByText("Piece takes whole numbers only.")).toBeVisible();
  await box(short).fill("13");
  await box(short).press("Enter");
  await box(same).fill("9");
  await expect(row(short)).toContainText("−2");
  await expect(row(same)).toContainText("Matches");
  await expect(page.getByText("2 counted, 1 differs")).toBeVisible();

  // Leaving with typed numbers asks first.
  await page.getByRole("link", { name: "Back to Stock" }).or(page.getByRole("button", { name: "Back to Stock" })).click();
  const ask = page.getByRole("dialog").or(page.getByRole("alertdialog"));
  await expect(ask.getByText("What you typed will be lost.")).toBeVisible();
  await ask.getByRole("button", { name: "Stay", exact: true }).click();
  await expect(box(short)).toHaveValue("13");

  // One goes out while the count is still open.
  const other = await context.newPage();
  await other.goto("/stock");
  await other.getByRole("button", { name: "Adjust stock", exact: true }).click();
  const adjust = other.getByRole("dialog");
  await adjust.getByRole("combobox").fill(short);
  await other.getByRole("option", { name: new RegExp(short) }).click();
  await adjust.getByRole("tab", { name: "Remove", exact: true }).click();
  await adjust.getByRole("textbox", { name: /^Quantity/ }).fill("1");
  await adjust.getByRole("textbox", { name: /^Note/ }).fill("Sold while counting");
  await adjust.getByRole("button", { name: "Save adjustment", exact: true }).click();
  await expect(adjust).toBeHidden({ timeout: 30_000 });
  await other.close();

  const save = async () => {
    await page.getByRole("button", { name: "Review and save", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Save count", exact: true }).click();
  };
  await save();
  await expect(row(short).getByText("Stock went from 15 to 14 after you typed this.", { exact: false })).toBeVisible({ timeout: 30_000 });
  await expect(row(short)).toContainText("14 Piece");
  await expect(row(short)).toContainText("−1");

  const shots = process.env.E2E_SHOTS;
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/stock-count.png`, fullPage: true });
  }

  await save();
  await expect(page.getByText("Count saved. 1 item changed.")).toBeVisible({ timeout: 30_000 });
  await expect(box(short)).toHaveValue("");
  expect(await onHandRow(page, short)).toContain("13");

  // The date box reads day first and says what is wrong.
  await page.goto("/quotations/new");
  const date = page.locator("#quoteDate");
  await date.fill("5/12");
  await date.press("Tab");
  await expect(date).toHaveValue("5 Dec 2026");
  await date.fill("29/2/2027");
  await date.press("Tab");
  await expect(page.getByText("February 2027 has 28 days.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open calendar for Quotation date" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/date-box.png`, fullPage: true });
});
