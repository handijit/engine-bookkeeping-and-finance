// Two tills of one currency are counted in one go: one short, the other over by the same amount.
// The screen, the days closed before and the report each say both; none says "Fark yok".
import { expect, test } from "@playwright/test";

import { menu } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("two tills of one currency close together, each with its own gap", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(15_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: false });
  const main = page.getByRole("main");
  const more = async (item: string): Promise<void> => {
    await menu(page, "Kasa ve banka");
    await main.getByRole("button", { name: "Diğer işlemler" }).first().click();
    await page.getByRole("menuitem", { name: item, exact: true }).click();
  };
  for (const [name, holds] of [
    ["Merkez kasa", "1.000"],
    ["Şube kasası", "500"],
  ] as const) {
    await more("Yeni kasa ya da banka");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Ad" }).fill(name);
    await dialog.getByRole("combobox").first().click();
    await page.getByRole("option", { name: "Kasa", exact: true }).click();
    await dialog.getByRole("textbox", { name: /bakiye/i }).fill(holds);
    await dialog.getByRole("button", { name: "Kaydet", exact: true }).click();
    await expect(page.getByRole("heading", { name }).first()).toBeVisible();
  }

  await more("Gün sonu");
  // Both tills stand on one screen: one is counted by its notes, the other's total is typed.
  await main
    .getByRole("button", { name: "Adetler · Merkez kasa", exact: true })
    .click();
  const pieces = main.getByRole("group", {
    name: "Adetler · Merkez kasa",
    exact: true,
  });
  for (const [note, number] of [
    ["200", "4"],
    ["100", "1"],
    ["50", "1"],
    ["20", "2"],
    ["5", "1"],
    ["1", "4"],
  ] as const)
    await pieces
      .getByRole("textbox", { name: `${note} TL`, exact: true })
      .fill(number);
  await main
    .getByRole("textbox", { name: /^Sayılan tutar \(TL\) · Şube kasası/ })
    .fill("501");
  await expect(main.getByText("Eksik 1,00 TL")).toBeVisible();
  await expect(main.getByText("Fazla 1,00 TL")).toBeVisible();
  await expect(main.getByText("Fark yok")).toHaveCount(0);
  for (const till of ["Merkez kasa", "Şube kasası"])
    await main
      .getByRole("textbox", { name: new RegExp(`^Fark nedeni · ${till}`) })
      .fill("Bozuk para karıştı");
  await main.getByRole("button", { name: "Kasayı kapat" }).click();
  await expect(
    page.getByText("Kasa kapandı.").filter({ visible: true }).first()
  ).toBeVisible();

  await page.getByRole("button", { name: "Tutanağı yazdır" }).click();
  const paper = page
    .getByTestId("document-preview")
    .filter({ visible: true })
    .frameLocator("iframe");
  await expect(paper.getByText("Eksik 1,00 TL")).toBeVisible();
  await expect(paper.getByText("Fazla 1,00 TL")).toBeVisible();
  await expect(paper.getByText("Fark yok")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await more("Geçmiş gün sonları");
  await expect(
    main.getByRole("row", { name: /Merkez kasa.*Eksik 1,00 TL/ })
  ).toBeVisible();
  await expect(
    main.getByRole("row", { name: /Şube kasası.*Fazla 1,00 TL/ })
  ).toBeVisible();

  await menu(page, "Raporlar");
  await main.getByText("Gün sonları", { exact: true }).click();
  await expect(main.getByRole("columnheader", { name: "Eksik" })).toBeVisible();
  await expect(main.getByRole("columnheader", { name: "Fazla" })).toBeVisible();
  const report = main.getByRole("grid", { name: "Gün sonları raporu" });
  await expect(
    report.getByRole("row", { name: /Merkez kasa.* 999,00 TL 1,00 TL – / })
  ).toBeVisible();
  await expect(
    report.getByRole("row", { name: /Şube kasası.* 501,00 TL – 1,00 TL / })
  ).toBeVisible();
  await expect(report).not.toContainText(/[-−]\d/);
  await app.close();
});
