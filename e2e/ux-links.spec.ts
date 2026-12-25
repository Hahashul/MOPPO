import { expect, test } from "@playwright/test";
import { signIn, tag } from "./helpers";

// The "Before launch" links: the customer page, the lists, page titles, not found and the way back to a list.
test.describe.configure({ mode: "serial" });

const NAME = `QA UX Cust ${tag()}`;

test("customer page shows invoices, payments and the statement; the list keeps its search", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/contacts/new");
  await page.locator("#name:visible").fill(NAME);
  await page.getByRole("button", { name: "Add contact", exact: true }).click();
  await expect(page).toHaveURL(/\/contacts\/[a-z0-9]{20,}$/);
  await expect(page).toHaveTitle("Contact · Moppo ERP");
  for (const text of ["No invoices yet.", "No payments yet."]) await expect(page.getByText(text)).toBeVisible();
  const url = page.url();

  await page.getByRole("button", { name: "Statement", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 }).getByRole("link", { name: NAME })).toHaveAttribute("href", new URL(url).pathname);

  await page.goto(`/contacts?q=${encodeURIComponent(NAME)}`);
  await page.getByRole("link", { name: NAME }).click();
  await expect(page).toHaveURL(url);
  await page.locator("header.sticky").getByRole("link", { name: "Contacts", exact: true }).click();
  await expect(page).toHaveURL(/\/contacts\?q=QA/);
});

test("payments of one contact, and a page that does not exist", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/payments?contact=cnotarealcontact000000000");
  await expect(page.getByRole("button", { name: "Remove filter: One contact" })).toBeVisible();
  await page.goto("/nowhere");
  await expect(page.getByText("Page not found.")).toBeVisible();
  await page.goto("/contacts/cnotarealcontact000000000");
  await expect(page.getByRole("link", { name: "Back to Dashboard" }).or(page.getByRole("button", { name: "Back to Dashboard" }))).toBeVisible();
});

test("staff get no statement", async ({ page }) => {
  await signIn(page, "STAFF");
  await page.goto(`/contacts?q=${encodeURIComponent(NAME)}`);
  await page.getByRole("link", { name: NAME }).click();
  await expect(page.getByText("No invoices yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Statement", exact: true })).toHaveCount(0);
});
