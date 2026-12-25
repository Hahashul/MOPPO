import { expect, test, type Page } from "@playwright/test";
import { createAndCompleteOrder, createItem, createRecipe, openingStock, signIn, tag } from "./helpers";

// T12: people and roles. The person added here is this file's own; no seeded user is changed.
test.setTimeout(300_000);
test.use({ viewport: { width: 1280, height: 800 } });

const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');

async function rowMenu(page: Page, name: string, item: RegExp) {
  await page.getByRole("button", { name: `Actions for ${name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

test("the only owner can't step down or turn themselves off", async ({ page }) => {
  await signIn(page, "OWNER");
  await page.goto("/settings/team");
  await expect(page.getByText("Add a second owner, so you are never locked out.")).toBeVisible();
  await page.getByRole("button", { name: "Actions for QA OWNER", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: /Change role/ })).toBeDisabled();
  await expect(page.getByRole("menuitem", { name: /Turn off access/ })).toBeDisabled();
  await page.keyboard.press("Escape");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Team & roles" })).toBeVisible();
    await test.info().attach(`team-${colorScheme}`, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
  }
});

test("add a person, set a password, change the role, turn access off", async ({ page, browser }) => {
  const t = tag();
  const name = `QA Team ${t}`;
  const email = `qa-team-${t.toLowerCase()}@e2e.moppo.test`;
  const password = `Qa-${t}-pass1`;

  await signIn(page, "OWNER");
  await page.goto("/settings/team");
  await page.getByRole("button", { name: "Add person", exact: true }).click();
  await page.locator("#member-name").fill(name);
  await page.locator("#member-email").fill(email);
  await dialog(page).getByRole("button", { name: "Add and get link", exact: true }).click();
  // Wait for the link: until then the first "Close" belongs to the Add dialog.
  await expect(page.getByRole("textbox", { name: "Sign-in link" })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Close", exact: true }).first().click();
  // Never joined: they can be removed, which frees the email.
  await rowMenu(page, name, /^Remove$/);
  await dialog(page).getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
  await page.getByRole("button", { name: "Add person", exact: true }).click();
  await page.locator("#member-name").fill(name);
  await page.locator("#member-email").fill(email);
  await dialog(page).getByRole("button", { name: "Add and get link", exact: true }).click();
  const link = await page.getByRole("textbox", { name: "Sign-in link" }).inputValue();
  expect(link).toContain("/set-password#");
  await dialog(page).getByRole("button", { name: "Close", exact: true }).first().click();

  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const person = await context.newPage();
  await person.goto(link);
  await person.locator("#password").fill(password);
  await person.locator("#confirmPassword").fill(password);
  await person.getByRole("button", { name: "Save password", exact: true }).click();
  await expect(person.getByText("Password saved. Sign in.")).toBeVisible();

  // Used links are dead.
  await person.goto("about:blank");
  await person.goto(link);
  await person.locator("#password").fill(password);
  await person.locator("#confirmPassword").fill(password);
  await person.getByRole("button", { name: "Save password", exact: true }).click();
  await expect(person.getByText(/This link has expired or was already used/)).toBeVisible();

  const signInPerson = async () => {
    await person.goto("/login");
    await person.locator("#email").fill(email);
    await person.locator("#password").fill(password);
    await person.getByRole("button", { name: "Sign in", exact: true }).click();
  };
  await signInPerson();
  await expect(person).toHaveURL(/\/dashboard/, { timeout: 30_000 });

  await page.reload();
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText("Active");

  // Staff: no buying or settings, by menu or by address.
  await expect(person.getByRole("link", { name: "Purchases", exact: true })).toHaveCount(0);
  await expect(person.getByRole("link", { name: "Settings", exact: true })).toHaveCount(0);
  for (const path of ["/purchases", "/settings", "/settings/team", "/settings/item-setup", "/payments/new?direction=paid"]) {
    await person.goto(path);
    await expect(person).toHaveURL(path.startsWith("/payments") ? /\/payments$/ : /\/dashboard/);
  }
  await person.goto("/payments");
  await expect(person.getByText("Money received from customers.")).toBeVisible();
  await expect(person.getByText("Paid", { exact: true })).toHaveCount(0);

  await rowMenu(page, name, /Change role/);
  await page.locator("#change-role").click();
  await page.getByRole("option", { name: /^Admin/ }).click();
  await dialog(page).getByRole("button", { name: "Change role", exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  await person.goto("/dashboard");
  await expect(person.getByRole("link", { name: "Purchases", exact: true }).first()).toBeVisible();
  await person.goto("/settings");
  await expect(person).toHaveURL(/\/settings$/);
  await person.goto("/settings/team");
  await expect(person).toHaveURL(/\/dashboard/);

  await rowMenu(page, name, /Turn off access/);
  await dialog(page).getByRole("button", { name: "Turn off access", exact: true }).click();
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText("Access off");
  await person.goto("/items");
  await expect(person).toHaveURL(/\/login/);
  await signInPerson();
  await expect(person.locator("#login-error")).toHaveText(/Your access is turned off/);
  await context.close();
});

test("staff see no cost anywhere", async ({ page }) => {
  const t = tag();
  const part = `QA Cost Part ${t}`;
  const out = `QA Cost Out ${t}`;
  await signIn(page, "OWNER");
  await createItem(page, { name: part, sku: `QA-CP-${t}`, type: "Raw material", unit: "Piece", gst: "18" });
  // createItem's URL check also matches /items/new, so wait for the saved item's page.
  await expect(page).toHaveURL(/\/items\/(?!new$)[a-z0-9]+$/);
  const partUrl = page.url();
  await createItem(page, { name: out, sku: `QA-CO-${t}`, type: "Sub-assembly", unit: "Piece", gst: "18" });
  await openingStock(page, [{ name: part, qty: "5", cost: "777.77" }]);
  await createRecipe(page, out, [{ name: part, qty: "1" }]);
  const orderUrl = await createAndCompleteOrder(page, out, "1");
  // The owner does see it, so the check below can fail.
  await page.goto(orderUrl);
  await expect(page.getByText("777.77").first()).toBeVisible();

  await signIn(page, "STAFF");
  for (const url of [`/items?q=${encodeURIComponent(part)}`, partUrl, `${partUrl}/edit`, orderUrl]) {
    await page.goto(url);
    await expect(page.getByText(part).or(page.locator("#name")).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await page.content(), url).not.toContain("777.77");
  }
  await page.goto(`${partUrl}/edit`);
  await expect(page.locator("#costPrice")).toHaveCount(0);

  await page.goto("/contacts?q=QA+Supplier");
  await page.getByRole("link", { name: "QA Supplier", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "QA Supplier" })).toBeVisible();
  await expect(page.locator('a[href^="/purchases"]')).toHaveCount(0);
});
