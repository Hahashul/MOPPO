import { expect, test, type Page } from "@playwright/test";
import { createItem, openingStock, pickSearch, signIn, tag } from "./helpers";

// Due date on an invoice, and the lock once money is taken: part paid blocks cancel, fully paid blocks edit too.
test.setTimeout(300_000);

const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
const NUMBER = /QAI\/\d{4}-\d{2}\/\d{4}/;
const RECEIPT = /^RCT\//;
const daysAgo = (n: number) => new Date(Date.now() + 5.5 * 3600_000 - n * 86_400_000).toISOString().slice(0, 10);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function receive(page: Page, number: string, amount: string) {
  await page.goto("/payments/new?direction=received");
  await pickSearch(page, page.locator("#contactId:visible"), "QA Customer", "QA Customer");
  await page.locator("#amount:visible").fill(amount);
  await page.getByLabel(`Settle ${number}`, { exact: true }).fill(amount);
  const save = button(page, "Save receipt");
  await expect(save).toBeEnabled({ timeout: 15_000 });
  await save.click();
  await expect(page.getByRole("heading", { name: RECEIPT })).toBeVisible({ timeout: 20_000 });
}

test("due date shows as overdue; payments lock cancel, then edit", async ({ page }) => {
  const item = `QA Due ${tag()}`;
  await signIn(page, "OWNER");
  await createItem(page, { name: item, sku: item.toUpperCase().replace(/ /g, "-"), type: "Trading item", unit: "Piece", gst: "18", price: "100" });
  await openingStock(page, [{ name: item, qty: "10", cost: "40" }]);

  await page.goto("/sales/new");
  await pickSearch(page, page.locator("#contactId:visible"), "QA Customer", "QA Customer");
  // Overdue, but never in a closed GST month: after the 10th, stay inside this month.
  const day = Number(daysAgo(0).slice(8));
  const invoiced = daysAgo(day > 10 ? Math.min(20, day - 1) : 20);
  await page.locator("#invoiceDate").fill(invoiced);
  await page.locator("#dueDate").fill(day > 10 ? invoiced : daysAgo(10));
  await pickSearch(page, page.getByLabel("Line 1 item", { exact: true }), item, item);
  await page.getByLabel("Line 1 quantity", { exact: true }).fill("2");
  await expect(page.getByText("236.00").locator("visible=true").first()).toBeVisible({ timeout: 15_000 });
  await button(page, "Save draft").click();
  await expect(page).toHaveURL(/\/sales\/[a-z0-9]+$/, { timeout: 20_000 });
  await expect(page.getByText("Overdue", { exact: true })).toHaveCount(0); // a draft owes nothing

  await button(page, "Issue invoice").click();
  await dialog(page).getByRole("button", { name: "Issue invoice", exact: true }).click();
  await expect(page.getByText(/Invoice .* issued\./)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Overdue", { exact: true })).toBeVisible({ timeout: 20_000 });
  const url = page.url();
  const number = (await page.getByText(NUMBER).first().innerText()).match(NUMBER)![0];

  // The list row says the same.
  const row = page.locator("tr").filter({ hasText: number });
  const menu = async () => {
    await page.goto("/sales");
    await row.getByRole("button", { name: /^Actions for / }).click();
  };
  const menuItem = (name: string) => page.getByRole("menuitem", { name, exact: true });
  await menu();
  await expect(row.getByText("Overdue", { exact: true })).toBeVisible();
  await expect(menuItem("Cancel invoice")).toBeVisible();

  // Part paid: no cancel, and the page says why. Editing is still allowed.
  await receive(page, number, "100.00");
  await page.goto(url);
  await expect(page.getByText("Take them off the invoice before cancelling it.")).toBeVisible();
  await expect(button(page, "Cancel invoice")).toHaveCount(0);
  await expect(button(page, "Edit invoice")).toBeVisible();

  await menu();
  await expect(menuItem("Edit invoice")).toBeVisible();
  await expect(menuItem("Cancel invoice")).toHaveCount(0);

  // Fully paid: no edit either, not even by address, and nothing is overdue.
  await receive(page, number, "136.00");
  await page.goto(url);
  await expect(page.getByText("This invoice is fully paid, so it can't be edited.")).toBeVisible();
  await expect(button(page, "Edit invoice")).toHaveCount(0);
  await expect(page.getByText("Overdue", { exact: true })).toHaveCount(0);
  await menu();
  await expect(menuItem("Print")).toBeVisible();
  await expect(menuItem("Edit invoice")).toHaveCount(0);
  await expect(menuItem("Cancel invoice")).toHaveCount(0);
  await expect(row.getByText("Overdue", { exact: true })).toHaveCount(0);
  await page.goto(`${url}/edit`);
  await expect(page).toHaveURL(url);
});
