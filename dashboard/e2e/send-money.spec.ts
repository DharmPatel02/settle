import { expect, test, type Page } from "@playwright/test";

// End to end against the real services: payments-api, Postgres, Redis and risk-service.
// Needs E2E_API_KEY (create one with `python -m payments_api.create_api_client`).
const apiKey = process.env.E2E_API_KEY ?? "";

async function createAccount(page: Page, owner: string) {
  await page.getByLabel("Owner name").fill(owner);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("row", { name: new RegExp(owner) })).toBeVisible();
}

function row(page: Page, owner: string) {
  return page.getByRole("row", { name: new RegExp(owner) });
}

async function optionValue(page: Page, label: string, owner: string): Promise<string> {
  const option = page.getByLabel(label).locator("option", { hasText: owner });
  await expect(option).toHaveCount(1);
  return (await option.getAttribute("value")) ?? "";
}

test("create accounts, deposit and send money exactly once", async ({ page }) => {
  test.skip(!apiKey, "Set E2E_API_KEY to run against the real stack.");
  const run = Date.now().toString(36);
  const alice = `Alice ${run}`;
  const bob = `Bob ${run}`;

  await page.goto("/settings");
  await page.getByLabel(/payments-api key/).fill(apiKey);
  await page.getByRole("button", { name: "Save" }).click();

  await page.goto("/");
  await createAccount(page, alice);
  await createAccount(page, bob);

  await row(page, alice).getByPlaceholder("Deposit amount").fill("100");
  await row(page, alice).getByRole("button", { name: "Deposit" }).click();
  await expect(row(page, alice)).toContainText("$100.00");

  await page.getByRole("link", { name: "Send money" }).click();
  await page.getByLabel("From").selectOption(await optionValue(page, "From", alice));
  await page.getByLabel("To").selectOption(await optionValue(page, "To", bob));
  await expect(page.getByText("Available: $100.00")).toBeVisible();
  await page.getByLabel(/Amount/).fill("12.34");

  // A double-click must move the money once.
  await page.getByRole("button", { name: "Send" }).dblclick();
  await expect(page.getByText("Transfer sent")).toBeVisible();
  await expect(page.getByText("COMPLETED")).toBeVisible();
  await expect(page.getByText(/Idempotency-Key/)).toBeVisible();

  await page.getByRole("link", { name: "Accounts", exact: true }).click();
  await expect(row(page, alice)).toContainText("$87.66");
  await expect(row(page, bob)).toContainText("$12.34");

  // The ledger shows the deposit credit and the single transfer debit.
  await row(page, alice).getByRole("link").first().click();
  await expect(page.getByText("$87.66")).toBeVisible();
  const amounts = page.locator("tbody td.num");
  await expect(amounts).toHaveText(["$100.00", "-$12.34"]);
});
