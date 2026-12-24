// Whoever opens another page while a write is under way stays there: the write is kept, and what it
// leads to does not open over the page the user went to.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { menu, slow, openRow } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const HELD = 1500;

const press = (page: Page, name: string): Promise<void> =>
  page
    .getByRole("main")
    .getByRole("button", { name, exact: true })
    .first()
    .click();
const choose = async (page: Page, name: string): Promise<void> => {
  await press(page, "Diğer işlemler");
  await page.getByRole("menuitem", { name, exact: true }).click();
};
const row = (page: Page, name: RegExp) =>
  page.getByRole("row", { name }).first();
const documents = async (page: Page, tab: string): Promise<void> => {
  await menu(page, "Faturalar");
  await page.getByRole("tab", { name: new RegExp(`^${tab}( \\d+)?$`) }).click();
};

/** Goes to Raporlar while the answer is held, and is still there well after it came. */
const leaves = async (page: Page): Promise<void> => {
  await menu(page, "Raporlar");
  const heading = page.getByRole("heading", { name: "Raporlar" }).first();
  await expect(heading).toBeVisible({ timeout: HELD - 500 });
  await page.waitForTimeout(HELD + 1000);
  await expect.soft(heading).toBeVisible();
};

test("a write that ends after its page was left pulls nobody back", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  for (const channel of [
    "billing.document.convert",
    "billing.document:remove",
    "billing.invoice.return",
  ])
    await slow(app, channel, HELD);

  await test.step("an invoice made of a dispatch", async () => {
    await documents(page, "İrsaliyeler");
    await openRow(row(page, /Marmara Otel/));
    await press(page, "Faturala");
    await leaves(page);
    await documents(page, "Taslak");
    await expect(row(page, /Marmara Otel/)).toBeVisible();
  });

  await test.step("a return made of an invoice", async () => {
    await documents(page, "Ödenmemiş");
    await openRow(row(page, /Çınar Kafe.*Kısmen/));
    await choose(page, "İadesini kes");
    await leaves(page);
    await documents(page, "Taslak");
    await expect(row(page, /Çınar Kafe/)).toBeVisible();
  });

  await test.step("a draft taken away", async () => {
    await openRow(row(page, /Çınar Kafe/));
    await choose(page, "Taslağı sil");
    await page
      .getByRole("alertdialog")
      .or(page.getByRole("dialog"))
      .last()
      .getByRole("button", { name: "Taslağı sil", exact: true })
      .click();
    await leaves(page);
    await documents(page, "Taslak");
    await expect(row(page, /Marmara Otel/)).toBeVisible();
    await expect(row(page, /Çınar Kafe/)).toHaveCount(0);
  });
  await app.close();
});
