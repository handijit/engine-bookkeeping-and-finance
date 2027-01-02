// The engine's own work, driven in the built host as a user does: a card opened, a list brought
// in and taken back, lines of the notebook, a statement, two cards made one, a stock count.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { answerDialogs, menu, settings, openRow, onView } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const folder = mkdtempSync(join(tmpdir(), "books-"));
const LIST = join(folder, "cariler.csv");
const PAPER = join(folder, "sozlesme.docx");
writeFileSync(
  LIST,
  "\uFEFFCari adı;Cari türü;Cep telefonu;Devir borç\nAli Demir Ticaret;Müşteri;0532 555 02 02;1.500,00\nVeli Gıda;Müşteri;0532 555 03 03;0\nOva Süt;Tedarikçi;;\n"
);
writeFileSync(PAPER, "PK\u0003\u0004 word");

const tab = (page: Page, name: string) =>
  page.getByRole("tab", { name: new RegExp(`^${name}`) }).click();
const dialog = (page: Page) => page.getByRole("dialog");
const save = (page: Page, name = "Kaydet") =>
  dialog(page).getByRole("button", { name, exact: true }).click();
/** Closes the notices: one with "Geri al" stays a quarter of a minute, and they lie over the page. */
const quiet = async (page: Page): Promise<void> => {
  const notices = page.getByRole("region", { name: "Bildirimler" });
  const close = notices.getByRole("button", { name: /kapat/i });
  await expect(async () => {
    while ((await close.count()) > 0)
      await close.first().click({ timeout: 1_000 });
    await expect(notices.getByRole("status")).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: 15_000 });
};
const more = async (page: Page, item: string): Promise<void> => {
  await onView(page)
    .getByRole("button", { name: "Diğer işlemler" })
    .first()
    .click();
  await page.getByRole("menuitem", { name: item }).click();
};
/** Opens a cari from its list, by its name. */
const openCard = async (page: Page, name: string): Promise<void> => {
  await menu(page, "Cariler");
  await tab(page, "Tümü");
  await openRow(page.getByRole("row", { name: new RegExp(name) }));
  await expect(page.getByRole("heading", { name }).first()).toBeVisible();
};

test("a small company's books, from the first card to the count", async () => {
  const { app, page, folder: appData } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: false });

  await test.step("a cari is opened with its previous debt", async () => {
    await menu(page, "Cariler");
    await page.getByRole("button", { name: "Yeni cari" }).first().click();
    await dialog(page).getByRole("textbox", { name: "Ad" }).fill("Ali Demir");
    await dialog(page)
      .getByRole("textbox", { name: "Telefon" })
      .fill("05325550101");
    await dialog(page)
      .getByRole("textbox", { name: "Önceki borcu" })
      .fill("1.250,50");
    await save(page);
    await expect(
      page.getByText("1.250,50 TL borçlu").filter({ visible: true }).first()
    ).toBeVisible();
  });

  await test.step("a card already there is opened from the notice, and nothing is written", async () => {
    await menu(page, "Cariler");
    await page.getByRole("button", { name: "Yeni cari" }).first().click();
    await dialog(page).getByRole("textbox", { name: "Ad" }).fill("Ali D.");
    await dialog(page)
      .getByRole("textbox", { name: "Telefon" })
      .fill("05325550101");
    await dialog(page)
      .getByRole("button", { name: /Ali Demir|aç|kullan/i })
      .first()
      .click();
    await expect(
      page.getByRole("heading", { name: "Ali Demir" }).first()
    ).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    await menu(page, "Cariler");
    await tab(page, "Tümü");
    await expect(
      page.getByText("1 cari", { exact: true }).filter({ visible: true })
    ).toBeVisible();
    await openRow(page.getByRole("row", { name: /Ali Demir/ }));
  });

  await test.step("a debt and a payment are written, the wrong one is taken back", async () => {
    await more(page, "Hızlı hareket");
    await dialog(page).getByRole("textbox", { name: "Tutar" }).fill("749,50");
    await dialog(page)
      .getByRole("textbox", { name: "Açıklama" })
      .fill("Toptan gıda");
    await save(page);
    await expect(
      page.getByText("2.000,00 TL borçlu").filter({ visible: true }).first()
    ).toBeVisible();
    await more(page, "Hızlı hareket");
    await dialog(page).getByText("Alacak", { exact: true }).click();
    await dialog(page).getByRole("textbox", { name: "Tutar" }).fill("500");
    await save(page);
    await expect(
      page.getByText("1.500,00 TL borçlu").filter({ visible: true }).first()
    ).toBeVisible();
    // Its message is still there on the list, and what it takes back is gone from the list at once.
    await menu(page, "Cariler");
    await tab(page, "Tümü");
    const line = page.getByRole("row", { name: /Ali Demir/ });
    await expect(line).toContainText("1.500,00");
    await page.getByRole("button", { name: "Geri al" }).last().click();
    await expect(line).toContainText("2.000,00");
    await openRow(line);
    await expect(
      page.getByText("2.000,00 TL borçlu").filter({ visible: true }).first()
    ).toBeVisible();
  });

  await test.step("the statement lists what is live and is printed", async () => {
    await tab(page, "Hesap dökümü");
    const table = page.getByRole("table", { name: /Hesap dökümü/ });
    await expect(table.getByText("Toptan gıda")).toBeVisible();
    await expect(table.getByText("Devir")).toBeVisible();
    await expect(table.getByText("500,00 TL", { exact: true })).toHaveCount(0);
    await page
      .getByRole("button", { name: "Hesap dökümünü yazdır" })
      .last()
      .click();
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
  });

  await test.step("a paper is kept beside the cari", async () => {
    await answerDialogs(app, { open: PAPER, save: join(folder, "kopya.docx") });
    await tab(page, "Dosyalar");
    await page.getByRole("button", { name: "Dosya ekle" }).first().click();
    await expect(
      page.getByText("sozlesme").filter({ visible: true }).first()
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Aç: sozlesme" })
    ).toBeVisible();
  });

  await test.step("a list is brought in and taken back whole", async () => {
    await answerDialogs(app, { open: LIST, save: LIST });
    const bringIn = async (): Promise<void> => {
      await settings(page, "İçe ve dışa aktarma");
      await page.getByRole("button", { name: "İçe aktarmayı başlat" }).click();
      const wizard = onView(page);
      await wizard.getByText("Cariler", { exact: true }).click();
      await wizard.getByRole("button", { name: "Dosya seç" }).click();
      await expect(wizard.getByText(/cariler.csv · 3 satır/)).toBeVisible();
      await wizard.getByRole("button", { name: "İleri" }).click();
      await expect(wizard.getByText("Sütunlar").first()).toBeVisible();
      await wizard.getByRole("button", { name: "İleri" }).click();
      await expect(wizard.getByText(/3 yeni kayıt eklenecek/)).toBeVisible();
      await wizard
        .getByRole("button", { name: "İçe aktar", exact: true })
        .click();
      await expect(
        page
          .getByText(/İçe aktarıldı: 3 yeni/)
          .filter({ visible: true })
          .last()
      ).toBeVisible();
    };
    await bringIn();
    await menu(page, "Cariler");
    await tab(page, "Tümü");
    await expect(
      page.getByText("4 cari", { exact: true }).filter({ visible: true })
    ).toBeVisible();
    await page.getByRole("button", { name: "Geri al" }).last().click();
    await expect(
      page.getByText("1 cari", { exact: true }).filter({ visible: true })
    ).toBeVisible();
    await bringIn();
    await menu(page, "Cariler");
    await tab(page, "Tümü");
    await expect(
      page.getByText("4 cari", { exact: true }).filter({ visible: true })
    ).toBeVisible();
  });

  await test.step("two cards of one customer become one, with both debts", async () => {
    await openCard(page, "Ali Demir Ticaret");
    await menu(page, "Cariler");
    // By its own name, whole: the merged-away card is another row whose name begins the same.
    await openRow(
      page.getByRole("row").filter({
        has: page
          .locator("[data-ui-record-link]")
          .filter({ hasText: /^\s*Ali Demir\s*$/ }),
      })
    );
    await more(page, "Başka cari ile birleştir");
    await dialog(page).getByRole("combobox").first().click();
    await page.keyboard.type("Ticaret");
    await page.getByRole("option", { name: /Ali Demir Ticaret/ }).click();
    await save(page, "Birleştir");
    await expect(
      page.getByText("3.500,00 TL borçlu").filter({ visible: true }).first()
    ).toBeVisible();
    await menu(page, "Cariler");
    await tab(page, "Tümü");
    await expect(
      page.getByText("3 cari", { exact: true }).filter({ visible: true })
    ).toBeVisible();
  });

  await test.step("the stock is counted and brought to the shelf's", async () => {
    await menu(page, "Ürünler");
    await page.getByRole("button", { name: "Yeni ürün" }).first().click();
    await dialog(page).getByRole("textbox", { name: "Ad" }).fill("Çay 1 kg");
    await dialog(page)
      .getByRole("textbox", { name: "Açılış stoğu" })
      .fill("10");
    await save(page);
    await expect(
      page.getByText("Stokta 10 adet").filter({ visible: true })
    ).toBeVisible();
    await menu(page, "Ürünler");
    await page
      .getByRole("button", { name: /Diğer|işlemler/i })
      .first()
      .click();
    await page.getByRole("menuitem", { name: "Stok sayımı" }).click();
    await page
      .getByRole("row", { name: /Çay 1 kg/ })
      .getByRole("gridcell")
      .nth(2)
      .click();
    await page.keyboard.type("7");
    await page.keyboard.press("Enter");
    await expect(
      page.getByText("1 üründe fark var").filter({ visible: true })
    ).toBeVisible();
    await page.getByRole("button", { name: "Sayımı yaz" }).click();
    await save(page, "Sayımı yaz");
    await expect(
      page
        .getByText("Sayım yazıldı: 0 fazla, 1 eksik, 0 aynı.")
        .filter({ visible: true })
    ).toBeVisible();
    await menu(page, "Ürünler");
    await expect(
      page.getByRole("row", { name: /Çay 1 kg/ }).getByText("7 adet")
    ).toBeVisible();
  });

  await test.step("an expense is paid from the till, and the till is counted and closed", async () => {
    for (const [name, kind, holds] of [
      ["Merkez kasa", "Kasa", "1.000"],
      ["Örnek Banka", "Banka", "0"],
    ] as const) {
      await menu(page, "Kasa ve banka");
      await more(page, "Yeni kasa ya da banka");
      await dialog(page).getByRole("textbox", { name: "Ad" }).fill(name);
      await dialog(page).getByRole("combobox").first().click();
      await page.getByRole("option", { name: kind, exact: true }).click();
      await dialog(page)
        .getByRole("textbox", { name: /bakiye/i })
        .fill(holds);
      await save(page);
      await expect(page.getByRole("heading", { name }).first()).toBeVisible();
    }
    await menu(page, "Kasa ve banka");
    await tab(page, "Gelir ve gider türleri");
    await page.getByRole("button", { name: "Yeni gelir gider türü" }).click();
    await dialog(page).getByRole("textbox", { name: "Ad" }).fill("Yakıt");
    await save(page);
    // The page waits in its tab as it was left, on the list just written in.
    await menu(page, "Kasa ve banka");
    await tab(page, "Kasa ve bankalar");
    await openRow(page.getByRole("row", { name: /Merkez kasa/ }));
    await page.getByRole("button", { name: "Gider yaz" }).click();
    await dialog(page).getByRole("textbox", { name: "Tutar" }).fill("250");
    await dialog(page)
      .getByRole("combobox", { name: /^Gider türü|^Tür/ })
      .click();
    await page.getByRole("option", { name: "Yakıt" }).click();
    await save(page, "Gideri kaydet");
    await expect(
      page.getByText("750,00 TL").filter({ visible: true }).first()
    ).toBeVisible();
    await page.getByRole("button", { name: "Gün sonu", exact: true }).click();
    const main = onView(page);
    await main.getByRole("textbox", { name: /^Sayılan tutar/ }).fill("750");
    await expect(main.getByText("Fark yok")).toBeVisible();
    await main.getByRole("button", { name: "Kasayı kapat" }).click();
    await expect(
      page.getByText("Kasa kapandı.").filter({ visible: true }).first()
    ).toBeVisible();
  });

  await test.step("an invoice is drafted, issued, paid in part and reported", async () => {
    await openCard(page, "Veli Gıda");
    await more(page, "Fatura bilgileri");
    for (const [name, value] of [
      [/Vergi no/, "1234567890"],
      [/^Adres/, "Çarşı Cd. 5"],
      [/^İl$/, "Kocaeli"],
      [/^İlçe/, "İzmit"],
    ] as const) {
      const box = dialog(page).getByRole("textbox", { name }).first();
      if ((await box.count()) > 0) await box.fill(value);
    }
    await save(page);
    await menu(page, "Bugün");
    await page.getByRole("button", { name: "Fatura kes" }).first().click();
    await quiet(page);
    // Nothing is missing on a paper just opened; issuing says what is.
    await expect(
      page.getByText("Düzeltilecekler").filter({ visible: true })
    ).toHaveCount(0);
    await page.getByRole("button", { name: /^Faturayı kes/ }).click();
    await expect(
      page.getByText("Düzeltilecekler").filter({ visible: true })
    ).toBeVisible();
    await page.getByRole("combobox", { name: /Cari/ }).click();
    // Typed and Entered at once, as a fast hand or a barcode reader does: the record that was
    // typed is taken, never one of the list before it.
    await page.keyboard.type("Veli");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("combobox", { name: /Cari/ })).toHaveValue(
      "Veli Gıda"
    );
    const line = page.getByRole("combobox", { name: /Satır ekle/ });
    await line.click();
    await page.keyboard.type("Çay 1 kg");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("row", { name: /Çay 1 kg/ })).toBeVisible();
    await line.click();
    await page.keyboard.type("Nakliye bedeli");
    await page.getByRole("option", { name: /“Nakliye bedeli” yaz/ }).click();
    const cells = page.getByRole("row", { name: /Nakliye bedeli/ });
    await cells.getByRole("gridcell").nth(3).click();
    await page.keyboard.type("1000");
    await page.keyboard.press("Enter");
    // VAT is said once, under the lines, never in one.
    await expect(cells).not.toContainText("%20");
    await expect(
      page.getByText("KDV %20", { exact: true }).filter({ visible: true })
    ).toBeVisible();
    await page.getByRole("button", { name: /^Taslağı kaydet/ }).click();
    await expect(
      page
        .getByText(/Taslak kaydedildi/)
        .filter({ visible: true })
        .last()
    ).toBeVisible();
    await quiet(page);
    await page.getByRole("button", { name: /^Faturayı kes/ }).click();
    await expect(
      page.getByText("Ödenmedi").filter({ visible: true }).first()
    ).toBeVisible();
    await page.getByRole("button", { name: "Tahsil et" }).first().click();
    await dialog(page).getByRole("textbox", { name: "Tutar" }).fill("400");
    await dialog(page).getByRole("button", { name: "Tahsil et" }).click();
    await expect(
      page.getByText("Kısmen ödendi").filter({ visible: true }).first()
    ).toBeVisible();
    await menu(page, "Faturalar");
    await tab(page, "Ödenmemiş");
    await expect(page.getByRole("row", { name: /Veli Gıda/ })).toBeVisible();
    await menu(page, "Raporlar");
    await onView(page).getByText("Satış ve alış", { exact: true }).click();
    await expect(
      page
        .getByRole("grid", { name: /Satış ve alış/ })
        .getByRole("gridcell", { name: "1.000,00 TL" })
    ).toBeVisible();
  });

  await test.step("closing takes a backup with the paper in it", async () => {
    const backups = (): string[] =>
      readdirSync(appData, { recursive: true, encoding: "utf8" })
        .filter((name) => /\.(?:yedek|zip)$/u.test(name))
        .map((name) => join(appData, name));
    const before = backups();
    await app.close();
    const [taken] = backups().filter((name) => !before.includes(name));
    expect(taken).toBeDefined();
    // The archive's directory names the paper, a Word file, beside the data.
    expect(readFileSync(taken as string, "latin1")).toMatch(
      /[0-9a-f]{64}\.docx/u
    );
  });
});
