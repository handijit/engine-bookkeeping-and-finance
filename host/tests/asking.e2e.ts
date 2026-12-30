// What the program asks about before it writes is answered in its place: the question crosses from
// the data process to the window, and "Evet, yine de" writes what was asked about.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { buttonOf, menu } from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** A new card typed and saved. */
const saveCard = async (page: Page): Promise<void> => {
  await menu(page, "Cariler");
  await buttonOf(page, "Yeni cari").first().click();
  const card = page.getByRole("dialog").last();
  await card.getByRole("textbox", { name: "Ad" }).fill("Ali Demir");
  await card.getByRole("textbox", { name: "Telefon" }).fill("05325550101");
  await card
    .getByRole("button", { name: /^Kaydet/ })
    .last()
    .click();
};

test("a second card of the same name and phone is asked about, and opened on a yes", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: false });
  const name = page.getByRole("heading", { name: "Ali Demir" });
  const cards = page.getByRole("row", { name: /Ali Demir/ });
  await saveCard(page);
  await name.first().waitFor();

  await saveCard(page);
  const question = page.getByText(/Ali Demir aynı telefonla zaten kayıtlı/);
  await expect(question.filter({ visible: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Evet, yine de" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await menu(page, "Cariler");
  await expect(cards).toHaveCount(2);
  await app.close();
});
