// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The engine adds its screens, dialogs and tasks (program-docs ux/) here.
import { join } from "node:path";

import {
  assertQaPassed,
  DEFAULT_ALLOW,
  DEFAULT_TERMS,
  defineQa,
  electronHooks,
  runQa,
} from "@handijitcom/qa";
import type { QaPage } from "@handijitcom/qa";
import { test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { PROGRAM } from "../program";
import { menu, settings } from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** qa hands its structural page; the program's page is Playwright's. */
const asPage = (page: QaPage): Page => page as unknown as Page;

const button = (name: string) => (page: QaPage) =>
  asPage(page).getByRole("button", { name, exact: true }).first().click();

/** Picks an item of a menu button: a record's "Diğer işlemler", a list's "…". */
const more = (name: string) => async (page: QaPage) => {
  const p = asPage(page);
  await p
    .getByRole("main")
    .getByRole("button", { name: /işlemler/ })
    .first()
    .click();
  await p.getByRole("menuitem", { name, exact: true }).click();
};

const tab = (page: QaPage, name: string) =>
  asPage(page)
    .getByRole("tab", { name: new RegExp(`^${name}`) })
    .click();

const card =
  (list: string, name: string, open: string | null = "Özet") =>
  async (page: QaPage): Promise<void> => {
    const p = asPage(page);
    await menu(p, list);
    await tab(page, "Tümü");
    await p
      .getByRole("row", { name: new RegExp(name) })
      .first()
      .click();
    await p.getByRole("heading", { name }).first().waitFor();
    if (open !== null) await tab(page, open);
  };

const moneyAccount =
  (name: string) =>
  async (page: QaPage): Promise<void> => {
    const p = asPage(page);
    await menu(p, "Kasa ve banka");
    await p
      .getByRole("row", { name: new RegExp(name) })
      .first()
      .click();
    await p.getByRole("heading", { name }).first().waitFor();
  };

const report = (name: string) => ({
  name: `Rapor: ${name}`,
  open: async (page: QaPage) => {
    await menu(asPage(page), "Raporlar");
    await asPage(page)
      .getByRole("main")
      .getByText(name, { exact: true })
      .click();
  },
});

const section = (name: string, dialogs: string[] = []) => ({
  name: `Ayarlar: ${name}`,
  open: (page: QaPage) => settings(asPage(page), name),
  dialogs: dialogs.map((label) => ({ name: label, open: button(label) })),
});
const menuDialog = (name: string) => ({ name, open: more(name) });

/**
 * The words of the design standard with this product's own (program-docs ux/, section 4): the user
 * calls a customer or a supplier "Cari" here, and the account's statement is "Hesap dökümü".
 */
const TERMS = [
  ...DEFAULT_TERMS.filter(({ pattern }) => !new RegExp(pattern).test("Cari")),
  ...[
    [/cari ekstre/iu, "Hesap dökümü"],
    [/vade endeksi/iu, "Vadeler"],
    [/finans hesabı/iu, "Kasa, Banka, Kart"],
    [/muacceliyet/iu, "Kalan borcun tamamını isteme koşulu"],
  ].map(([pattern, instead]) => ({
    pattern: pattern as RegExp,
    instead: instead as string,
  })),
];

test("QA gates", async () => {
  test.setTimeout(120 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const qa = defineQa({
    terms: TERMS,
    allow: [...DEFAULT_ALLOW, /hesap döküm\p{L}*/iu],
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    viewports: [
      { width: 1280, height: 800 },
      { width: 1920, height: 1080 },
    ],
    routes: [
      {
        name: "Bugün",
        open: { menu: "Bugün" },
        dialogs: [{ name: "Hızlı hareket", open: button("Hızlı hareket") }],
      },
      {
        name: "Görevler",
        open: async (page) => {
          await menu(asPage(page), "Bugün");
          await button("Tümü")(page);
        },
      },
      {
        name: "Cariler",
        open: { menu: "Cariler" },
        tabs: ["Tedarikçiler", "Personel", "Borçlular", "Tümü"],
        dialogs: [
          { name: "Yeni cari", open: button("Yeni cari") },
          { name: "Süz", open: button("Süz") },
        ],
      },
      {
        name: "Cari",
        open: card("Cariler", "Bereket Lokantası"),
        tabs: ["Hesap dökümü", "Notlar ve söz", "Mutabakat", "Belgeler"],
        dialogs: [
          { name: "Hızlı hareket", open: button("Hızlı hareket") },
          { name: "Yetkili ekle", open: button("Yetkili ekle") },
          ...[
            "Mutabakat mektubu",
            "Bilgileri düzenle",
            "Fatura bilgileri",
            "Limit, vade ve grup",
            "Önceki borç",
            "Başka cari ile birleştir",
            "Sil",
          ].map(menuDialog),
        ],
      },
      {
        name: "Cari: söz",
        open: card("Cariler", "Bereket Lokantası", "Notlar ve söz"),
        dialogs: ["Ödeme sözü ekle", "Not ekle"].map((name) => ({
          name,
          open: button(name),
        })),
      },
      {
        name: "Görevler: yeni görev",
        open: async (page) => {
          await menu(asPage(page), "Bugün");
          await button("Tümü")(page);
          await button("Yeni görev")(page);
        },
      },
      {
        name: "Cari: hareket",
        open: card("Cariler", "Bereket Lokantası", "Hesap dökümü"),
        dialogs: [
          {
            name: "Cari hareketi",
            open: (page) =>
              asPage(page)
                .getByRole("table")
                .getByText("Nakit ödeme")
                .first()
                .click(),
          },
        ],
      },
      {
        name: "Cari: mektup",
        open: card("Cariler", "Marmara Otel", "Mutabakat"),
      },
      { name: "Cari: döviz", open: card("Cariler", "Baltic Foods Ltd.") },
      { name: "Cari: tedarikçi", open: card("Cariler", "Ova Un Sanayi") },
      {
        name: "Ürünler",
        open: { menu: "Ürünler" },
        tabs: ["Hizmetler", "Kritik stok", "Tümü"],
        dialogs: [
          { name: "Yeni ürün", open: button("Yeni ürün") },
          { name: "Süz", open: button("Süz") },
        ],
      },
      {
        name: "Ürün",
        open: card("Ürünler", "Bulgur 5 kg"),
        tabs: ["Stok", "Hareketler"],
        dialogs: [
          { name: "Stok girişi", open: button("Stok girişi") },
          ...[
            "Fiyat ve vergi",
            "Stok çıkışı",
            "Depolar arası aktar",
            "Sil",
          ].map(menuDialog),
        ],
      },
      { name: "Hizmet", open: card("Ürünler", "Nakliye", null) },
      {
        name: "Stok sayımı",
        open: async (page) => {
          await menu(asPage(page), "Ürünler");
          await more("Stok sayımı")(page);
        },
        dialogs: [{ name: "Süz", open: button("Süz") }],
      },
      {
        name: "Kasa ve banka",
        open: { menu: "Kasa ve banka" },
        tabs: ["Gelir ve gider", "Kasa ve bankalar"],
        dialogs: [
          { name: "Gider yaz", open: button("Gider yaz") },
          { name: "Süz", open: button("Süz") },
          ...["Gelir yaz", "Virman", "Yeni kasa ya da banka"].map(menuDialog),
        ],
      },
      {
        name: "Kasa",
        open: moneyAccount("Merkez kasa"),
        tabs: ["Bilgiler"],
        dialogs: ["Bilgileri düzenle", "Kullanımdan kaldır"].map(menuDialog),
      },
      {
        name: "Banka",
        open: moneyAccount("Ziraat Bankası"),
        tabs: ["Bilgiler"],
        dialogs: ["Bilgileri düzenle"].map(menuDialog),
      },
      {
        name: "Kart",
        open: moneyAccount("Şirket kartı"),
        tabs: ["Bilgiler"],
        dialogs: ["Bilgileri düzenle"].map(menuDialog),
      },
      {
        name: "Gider",
        open: async (page) => {
          await moneyAccount("Ziraat Bankası")(page);
          await asPage(page)
            .getByRole("row", { name: /Elektrik faturası/ })
            .click();
          await asPage(page).getByText("Fiş ve belgeler").waitFor();
        },
        dialogs: [
          {
            name: "Geri al",
            open: (page) =>
              asPage(page)
                .getByRole("button", { name: "Geri al" })
                .first()
                .click(),
          },
        ],
      },
      {
        name: "Gün sonu",
        open: async (page) => {
          await menu(asPage(page), "Kasa ve banka");
          await more("Gün sonu")(page);
        },
      },
      {
        name: "Geçmiş gün sonları",
        open: async (page) => {
          await menu(asPage(page), "Kasa ve banka");
          await more("Geçmiş gün sonları")(page);
        },
      },
      { name: "Raporlar", open: { menu: "Raporlar" } },
      ...[
        "Borçlular ve yaşlandırma",
        "Alacaklılar ve yaşlandırma",
        "Risk aşımı",
        "Cari bakiyeleri",
        "Ödeme sözleri",
        "Gelir ve gider",
        "Kasa ve banka hareketleri",
        "Gün sonları",
        "Kredi ve kart borçları",
        "Stok durumu",
        "Fiyat listesi",
      ].map(report),
      {
        name: "İçe aktarma",
        open: async (page) => {
          await settings(asPage(page), "İçe ve dışa aktarma");
          await button("İçe aktarmayı başlat")(page);
        },
      },
      section("Firma"),
      section("Yaşlandırma"),
      section("Hazır açıklamalar", ["Hazır açıklama ekle"]),
      section("Cari grupları", ["Cari grubu ekle"]),
      section("Etiketler", ["Etiket ekle"]),
      section("Gelir ve gider türleri", ["Gelir gider türü ekle"]),
      section("Ürün grupları", ["Ürün grubu ekle"]),
      section("Depolar", ["Depo ekle"]),
      section("Barkod etiketi"),
      section("Dönem kilidi", ["Dönemi kilitle"]),
      ...["Örnek veri", "Yedekleme", "Lisans"].map((name) => section(name)),
    ],
    tasks: [
      {
        name: "Hızlı hareket yaz",
        budget: { clicks: 4 },
        start: { menu: "Bugün" },
        run: async (page) => {
          const p = asPage(page);
          await button("Hızlı hareket")(page);
          await p.getByRole("dialog").getByRole("combobox").first().click();
          await p.getByRole("option", { name: /Çınar Kafe/ }).click();
          await p.getByRole("textbox", { name: "Tutar" }).fill("250");
          await p
            .getByRole("dialog")
            .getByRole("button", { name: "Kaydet" })
            .click();
          await p.getByText(/Çınar Kafe: 250,00 TL borç yazıldı/).waitFor();
        },
      },
      {
        name: "Hesap dökümünü yazdır",
        budget: { clicks: 3 },
        start: { menu: "Bugün" },
        run: async (page) => {
          const p = asPage(page);
          await menu(p, "Cariler");
          await p
            .getByRole("row", { name: /Aydın Market/ })
            .first()
            .click();
          await button("Hesap dökümünü yazdır")(page);
          await p.getByRole("dialog").waitFor();
        },
      },
    ],
  });
  const result = await runQa(page, qa, {
    out: join(import.meta.dirname, "../qa-report"),
  });
  await app.close();
  assertQaPassed(result);
});
