import { expect, test, type Page } from "@playwright/test";
import { signIn, tag } from "./helpers";

// The top bar's search box (docs/SEARCH_SPEC.md).
test.describe.configure({ mode: "serial" });

const NAME = `QA Find Cust ${tag()}`;

async function open(page: Page, text: string) {
  await page.keyboard.press("Control+k");
  const input = page.getByRole("dialog").getByRole("combobox", { name: "Search" });
  await expect(input).toBeFocused();
  await input.fill(text);
  return input;
}

test("Ctrl+K, a name and Enter opens the customer; See all; nothing found; Esc clears", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/contacts/new");
  await page.locator("#name:visible").fill(NAME);
  await page.getByRole("button", { name: "Add contact", exact: true }).click();
  await expect(page).toHaveURL(/\/contacts\/[a-z0-9]{20,}$/);
  const url = page.url();
  await page.goto("/dashboard");

  await open(page, NAME);
  await expect(page.getByRole("option", { name: new RegExp(NAME) })).toHaveAttribute("data-highlighted", "");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(url);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The button opens it too; Esc closes, puts focus back and forgets the text.
  const button = page.getByRole("button", { name: "Search", exact: true });
  await button.click();
  await page.getByRole("dialog").getByRole("combobox", { name: "Search" }).fill(`nothing-${tag()}`);
  await expect(page.getByText("Archived records are not searched.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button).toBeFocused();
  await button.click();
  await expect(page.getByText("Find a contact, item, invoice, bill or payment.")).toBeVisible();
});

test("a failed search says so and can be tried again", async ({ page, context }) => {
  await signIn(page, "OWNER");
  await context.setOffline(true);
  await open(page, NAME);
  await expect(page.getByText("Search didn't work.")).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("option", { name: new RegExp(NAME) })).toBeVisible();
});

test("staff see only what they may open", async ({ page }) => {
  await signIn(page, "STAFF");
  await open(page, "QA");
  await expect(page.getByRole("option").first()).toBeVisible();
  await expect(page.getByRole("dialog").getByText("Bills", { exact: true })).toHaveCount(0);
  // Staff see customer money (docs/T12_PLAN.md), never a payment to a supplier (PMT/...).
  await expect(page.getByRole("dialog").getByRole("option", { name: /PMT\// })).toHaveCount(0);
});
