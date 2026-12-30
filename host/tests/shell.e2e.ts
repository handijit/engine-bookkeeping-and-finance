// The parts every program shares, driven in the built host as a user does.
import { expect, test } from "@playwright/test";
import type { Locator } from "@playwright/test";

import { menu, settings, openRow, onView } from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

test("the shared parts work in the built host", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: false });

  await test.step("the company typed at the first start is in Ayarlar and is changed there", async () => {
    await settings(page, "Firma");
    await expect(page.getByRole("textbox", { name: /Firma adı/ })).toHaveValue(
      "Demir Ticaret"
    );
    await page
      .getByRole("textbox", { name: "İl", exact: true })
      .fill("Kocaeli");
    await page.getByRole("button", { name: "Kaydet" }).first().click();
    await expect(
      page.getByText("Firma bilgileri kaydedildi.").filter({ visible: true })
    ).toBeVisible();
  });

  await test.step("every menu item opens", async () => {
    await menu(page, "Raporlar");
    await expect(
      page.getByRole("heading", { name: "Raporlar" }).first()
    ).toBeVisible();
    await menu(page, "Bugün");
    await expect(
      page.getByRole("heading", { name: "Bugün" }).first()
    ).toBeVisible();
  });

  await test.step("Ctrl+N presses a screen's own button for a new record, whatever its name", async () => {
    await menu(page, "Kasa ve banka");
    await expect(
      page.getByRole("button", { name: "Gider yaz" }).first()
    ).toBeVisible();
    await page.keyboard.press("ControlOrMeta+n");
    await expect(page.getByRole("dialog", { name: "Gider yaz" })).toBeVisible();
  });
  await app.close();
});

// ORTAK section 11: without a valid license every write is greyed and says why; reading, printing,
// exports and backups stay open. The engine adds its own writes here: a write without `isWrite`
// on a page's action, or a dialog that is not `WriteFormDialog`, stays open and fails.
test("the program is read-only while its license is not valid", async () => {
  const { app, page } = await launchReadOnlyHost("Demir Ticaret");
  page.setDefaultTimeout(10_000);
  // By its words: a greyed button may draw its reason beside them, which joins its name.
  const greyed = (name: string) =>
    expect(
      page.getByRole("button").filter({ hasText: name }).first(),
      name
    ).toBeDisabled();
  const open = (name: string) =>
    expect(page.getByRole("button", { name }).first(), name).toBeEnabled();
  const tab = (name: string) =>
    page.getByRole("tab", { name: new RegExp(`^${name}`) }).click();
  await greyed("Fatura kes");
  await page.getByRole("button", { name: "Tümü" }).first().click();
  for (const name of ["Yeni görev", "İptal et", "Tamamla"]) await greyed(name);
  await menu(page, "Cariler");
  await greyed("Yeni cari");
  await tab("Tümü");
  await openRow(page.getByRole("row", { name: /Bereket Lokantası/ }));
  await greyed("Tahsil et");
  await open("Hesap dökümünü yazdır");
  await page.getByRole("button", { name: "Diğer işlemler" }).click();
  for (const name of [
    "Hızlı hareket",
    "Mutabakat mektubu",
    "Bilgileri düzenle",
    "Fatura bilgileri",
    "Limit, vade ve grup",
    "Önceki borç",
    "Başka cari ile birleştir",
    "Pasif yap",
  ])
    await expect(
      page.getByRole("menuitem").filter({ hasText: name }).first(),
      name
    ).toBeDisabled();
  await page.keyboard.press("Escape");
  await tab("Hesap dökümü");
  await onView(page)
    .getByRole("table")
    .getByText("Nakit ödeme")
    .first()
    .click();
  await expect(
    page.getByRole("dialog").getByText("6.000,00 TL").first()
  ).toBeVisible();
  await greyed("Hareketi sil");
  await page.keyboard.press("Escape");
  await tab("Notlar ve söz");
  for (const name of ["Ödeme sözü ekle", "Sil", "Yeni görev", "Not ekle"])
    await greyed(name);
  await tab("Mutabakat");
  await greyed("Mutabakat mektubu yaz");
  await tab("Dosyalar");
  await greyed("Dosya ekle");
  await menu(page, "Faturalar");
  for (const name of ["Fatura kes", "Alış faturası gir"]) await greyed(name);
  await onView(page)
    .getByRole("button", { name: /işlemler/ })
    .first()
    .click();
  for (const name of [
    "İrsaliye kes",
    "Alış irsaliyesi gir",
    "Serbest meslek makbuzu kes",
    "Gider pusulası yaz",
    "Proforma hazırla",
  ])
    await expect(
      page.getByRole("menuitem").filter({ hasText: name }).first(),
      name
    ).toBeDisabled();
  await page.keyboard.press("Escape");
  await tab("Tümü");
  await openRow(page.getByRole("row", { name: /Çınar Kafe.*Kısmen/ }).first());
  await greyed("Tahsil et");
  await open("Yazdır");
  await onView(page)
    .getByRole("button", { name: "Diğer işlemler" })
    .first()
    .click();
  for (const name of ["Matbu form no", "İadesini kes", "İptal et"])
    await expect(
      page.getByRole("menuitem").filter({ hasText: name }).first(),
      name
    ).toBeDisabled();
  await page.keyboard.press("Escape");
  await menu(page, "Ürünler");
  await greyed("Yeni ürün");
  await openRow(page.getByRole("row", { name: /Bulgur 5 kg/ }));
  await greyed("Stok girişi");
  await menu(page, "Kasa ve banka");
  await greyed("Gider yaz");
  await onView(page)
    .getByRole("button", { name: /işlemler/ })
    .first()
    .click();
  for (const name of ["Gelir yaz", "Virman", "Yeni kasa ya da banka"])
    await expect(
      page.getByRole("menuitem").filter({ hasText: name }).first(),
      name
    ).toBeDisabled();
  // Without writing there is no day to close: the days closed before are shown.
  await page.getByRole("menuitem", { name: "Gün sonu", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Geçmiş gün sonları" }).first()
  ).toBeVisible();
  await greyed("Gün sonu yap");
  await menu(page, "Kasa ve banka");
  await tab("Kasa ve bankalar");
  await openRow(page.getByRole("row", { name: /Vadesiz TL/ }));
  for (const name of ["Gider yaz", "Virman"]) await greyed(name);
  await page.getByRole("button", { name: "Diğer işlemler" }).click();
  for (const name of ["Gelir yaz", "Bilgileri düzenle", "Kullanımdan kaldır"])
    await expect(
      page.getByRole("menuitem").filter({ hasText: name }).first(),
      name
    ).toBeDisabled();
  await page.keyboard.press("Escape");
  await openRow(page.getByRole("row", { name: /Elektrik faturası/ }));
  await greyed("Geri al");
  await tab("Fiş ve belgeler");
  await greyed("Dosya ekle");
  await settings(page, "Firma");
  const save = page.getByRole("button", { name: "Kaydet" }).first();
  await expect(save).toBeDisabled();
  await save.locator('xpath=ancestor::*[@tabindex="0"][1]').focus();
  await expect(page.getByRole("tooltip")).toBeVisible();
  await settings(page, "Belge serileri");
  await greyed("Yeni belge serisi");
  for (const [of, list, name] of [
    ["Cariler", "Gruplar", "Yeni cari grubu"],
    ["Ürünler", "Gruplar", "Yeni ürün grubu"],
    ["Ürünler", "Depolar", "Yeni depo"],
    ["Kasa ve banka", "Gelir ve gider türleri", "Yeni gelir gider türü"],
    ["Kasa ve banka", "Hazır açıklamalar", "Yeni hazır açıklama"],
    ["Kasa ve banka", "Eşleştirme kuralları", "Yeni eşleştirme kuralı"],
  ] as const) {
    await menu(page, of);
    await page.getByRole("tab", { name: list, exact: true }).click();
    await greyed(name);
  }
  await menu(page, "Vadeler");
  await greyed("Tahsil et");
  await tab("Geciken");
  for (const name of ["Tahsil et", "Ertele"]) await greyed(name);
  await tab("Tekrarlayanlar");
  await greyed("Yeni tekrarlayan kayıt");
  for (const name of ["Durdur", "Sil"]) await greyed(name);
  await menu(page, "Çek ve senet");
  for (const name of ["Çek ya da senet al", "Tahsile ver"]) await greyed(name);
  await openRow(page.getByRole("row", { name: /4471833/ }));
  await greyed("Tahsile ver");
  await tab("Evrak görseli");
  await greyed("Dosya ekle");
  await menu(page, "Kasa ve banka");
  await tab("Kasa ve bankalar");
  await openRow(page.getByRole("row", { name: /Vadesiz TL/ }));
  await tab("Ekstre eşleştirme");
  for (const name of [
    "Kesin önerileri onayla",
    "Hepsini onayla",
    "Ekstre yükle",
    "Onayla",
    "Eşleştir",
    "Yok say",
  ])
    await greyed(name);
  await menu(page, "Raporlar");
  await onView(page).getByText("Dönem kapanışı", { exact: true }).click();
  await greyed("Dönemi kapat ve aktar");
  await settings(page, "Yedekleme");
  await open("Şimdi yedek al");
  await app.close();
});

// How late a debt is stands once wherever the debt is said: all of it late, a part of it, none.
test("a debt says how late it is once, on Bugün, in Borçlular and on the cari's page", async () => {
  const { app, page } = await launchReadOnlyHost("Demir Ticaret");
  page.setDefaultTimeout(10_000);
  const saysOnce = async (
    place: Locator,
    words: readonly string[],
    times: number
  ): Promise<void> => {
    for (const text of words) await expect(place).toContainText(text);
    const said = (await place.innerText()).match(/\d+\s+gün/gu) ?? [];
    expect(said, words.join(", ")).toHaveLength(times);
  };
  const today = (name: string) =>
    page
      .getByRole("listitem")
      .filter({ hasText: name })
      .filter({ hasText: "gecik" });
  await saysOnce(
    today("Güneş Büfe"),
    ["2.800,00 TL borçlu", "110 gün gecikti"],
    1
  );
  await saysOnce(
    today("Bereket Lokantası"),
    ["21.150,00 TL borç", "gecikmiş 17.750,00 TL (35 gün)"],
    1
  );
  await expect(today("Marmara Otel")).toHaveCount(0);
  for (const [name, words, times] of [
    ["Güneş Büfe", ["2.800,00 TL borç · 110 gün gecikti"], 1],
    [
      "Bereket Lokantası",
      ["21.150,00 TL borç, gecikmiş 17.750,00 TL (35 gün)"],
      1,
    ],
    ["Marmara Otel", ["TL borçlu"], 0],
  ] as const) {
    await menu(page, "Cariler");
    await page.getByRole("tab", { name: /^Borçlular/ }).click();
    const row = page.getByRole("row", { name: new RegExp(name) });
    await saysOnce(row, [], times);
    await openRow(row);
    const head = onView(page)
      .getByText(/TL\s+borç/)
      .first();
    await saysOnce(head, words, times);
  }
  await app.close();
});

test("a list a figure of the bottom bar narrowed says so, and one press brings all of it back", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const figure = (label: string): Promise<void> =>
    page
      .getByRole("button", { name: new RegExp(`^${label} [\\d−-]`) })
      .first()
      .click();
  const clear = onView(page).getByRole("button", {
    name: "Süzgeci temizle",
    exact: true,
  });
  const rows = onView(page).getByRole("table").locator("tbody tr");
  const chosen = onView(page).getByRole("tab", { selected: true });

  for (const [label, item, tab] of [
    ["Kasa", "Kasa ve banka", "Kasa ve bankalar"],
    ["Banka", "Kasa ve banka", "Kasa ve bankalar"],
    ["Vadesi geçen", "Vadeler", "Geciken"],
  ] as const)
    await test.step(`${label}: its list stays narrowed, and is cleared`, async () => {
      await figure(label);
      await expect(clear).toBeVisible();
      await menu(page, "Bugün");
      await menu(page, item);
      await expect(chosen).toContainText(tab);
      await expect(clear).toBeVisible();
      // The tab counts all of them, whatever narrows its rows.
      const all = Number(/\d+/.exec((await chosen.textContent()) ?? "")?.[0]);
      expect(await rows.count()).toBeLessThan(all);
      await clear.click();
      await expect(rows).toHaveCount(all);
      await expect(clear).toHaveCount(0);
      // What the bar narrowed it to does not come back with the page.
      await menu(page, "Bugün");
      await menu(page, item);
      await expect(rows).toHaveCount(all);
      await expect(clear).toHaveCount(0);
    });

  for (const [label, tab] of [
    ["Alacak", "Borçlular"],
    ["Borç", "Borçlu olduklarımız"],
  ] as const)
    await test.step(`${label}: its list is a tab of its own, with nothing to clear`, async () => {
      await figure(label);
      await menu(page, "Bugün");
      await menu(page, "Cariler");
      await expect(chosen).toContainText(tab);
      const all = Number(/\d+/.exec((await chosen.textContent()) ?? "")?.[0]);
      await expect(rows).toHaveCount(all);
      await expect(clear).toHaveCount(0);
    });
  await app.close();
});
