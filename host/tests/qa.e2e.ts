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

/** Opens a document from every document, by what its row says. */
const document =
  (row: RegExp) =>
  async (page: QaPage): Promise<void> => {
    const p = asPage(page);
    await menu(p, "Faturalar");
    await tab(page, "Tümü");
    await p.getByRole("row", { name: row }).first().click();
    await p.getByRole("tab", { name: /^Belge/ }).waitFor();
  };

const newDocument = async (page: QaPage): Promise<void> => {
  await menu(asPage(page), "Faturalar");
  await button("Fatura kes")(page);
  await asPage(page).getByRole("combobox", { name: /Cari/ }).waitFor();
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
/** A small list or the rules of a page: a tab after its states. */
const listTab = (of: string, name: string, dialogs: string[] = []) => ({
  name: `${of}: ${name}`,
  open: async (page: QaPage) => {
    await menu(asPage(page), of);
    await asPage(page).getByRole("tab", { name, exact: true }).click();
  },
  dialogs: dialogs.map((label) => ({ name: label, open: button(label) })),
});
const menuDialog = (name: string) => ({ name, open: more(name) });

/**
 * The words of the design standard with this product's own (program-docs ux/, section 4): the user
 * calls a customer or a supplier "Cari" here, the account's statement is "Hesap dökümü", and a credit
 * card is a "Kart".
 */
const TERMS = [
  ...DEFAULT_TERMS.filter(
    ({ pattern }) =>
      !["Cari", "Kart"].some((word) => new RegExp(pattern).test(word))
  ),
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

/** A bank's account number and the accountant's account code are called what they are. */
const ALLOW = [
  ...DEFAULT_ALLOW,
  /hesap döküm\p{L}*/iu,
  /hesap numara\p{L}*/iu,
  /muhasebe hesap kodu/iu,
];

test("QA gates", async () => {
  test.setTimeout(120 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const qa = defineQa({
    terms: TERMS,
    allow: ALLOW,
    // A till's balance and a month's difference are signed sums, nobody's debt.
    rules: {
      balanceExempt: [
        "Kasa ve banka",
        "Kasa",
        "Banka",
        "Kart",
        "Rapor: Gelir ve gider",
        "Rapor: Gün sonları",
      ],
    },
    app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
    viewports: [
      { width: 1280, height: 800 },
      { width: 1920, height: 1080 },
    ],
    routes: [
      {
        name: "Bugün",
        open: { menu: "Bugün" },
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
        tabs: [
          "Hesap dökümü",
          "Belgeler",
          "Notlar ve söz",
          "Mutabakat",
          "Dosyalar",
        ],
        dialogs: [
          { name: "Tahsil et", open: button("Tahsil et") },
          { name: "Yetkili ekle", open: button("Yetkili ekle") },
          ...[
            "Hızlı hareket",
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
        name: "Faturalar",
        open: { menu: "Faturalar" },
        tabs: [
          "Taslak",
          "Ödenmemiş",
          "Ödenmiş",
          "İrsaliyeler",
          "İptal",
          "Tümü",
        ],
        dialogs: [{ name: "Süz", open: button("Süz") }],
      },
      {
        name: "Fatura",
        open: document(/Çınar Kafe.*Kısmen/),
        tabs: ["Tahsilatlar"],
        dialogs: [
          { name: "Tahsil et", open: button("Tahsil et") },
          ...["Matbu form no", "İptal et"].map(menuDialog),
        ],
      },
      { name: "Alış faturası", open: document(/Ova Un Sanayi/) },
      { name: "İrsaliye", open: document(/Marmara Otel.*irsaliye/i) },
      { name: "İptal fatura", open: document(/Güneş Büfe.*İptal/) },
      { name: "Yeni fatura", open: newDocument },
      { name: "Taslak fatura", open: document(/Aydın Market.*Taslak/) },
      ...[
        "Alış faturası gir",
        "İrsaliye kes",
        "Serbest meslek makbuzu kes",
        "Gider pusulası yaz",
      ].map((name) => ({
        name: `Yeni belge: ${name}`,
        open: async (page: QaPage) => {
          await menu(asPage(page), "Faturalar");
          await more(name)(page);
        },
      })),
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
          await asPage(page)
            .getByRole("tab", { name: /^Fiş ve belgeler/ })
            .waitFor();
        },
        tabs: ["Fiş ve belgeler"],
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
      listTab("Cariler", "Gruplar", ["Cari grubu ekle"]),
      listTab("Cariler", "Etiketler", ["Etiket ekle"]),
      listTab("Cariler", "Kurallar"),
      listTab("Ürünler", "Gruplar", ["Ürün grubu ekle"]),
      listTab("Ürünler", "Depolar", ["Depo ekle"]),
      listTab("Kasa ve banka", "Gelir ve gider türleri", [
        "Gelir gider türü ekle",
      ]),
      listTab("Kasa ve banka", "Hazır açıklamalar", ["Hazır açıklama ekle"]),
      { name: "Raporlar", open: { menu: "Raporlar" } },
      {
        ...report("Dönem kapanışı"),
        dialogs: [{ name: "Dönemi kilitle", open: button("Dönemi kilitle") }],
      },
      ...[
        "Günlük özet",
        "Borçlular ve yaşlandırma",
        "Alacaklılar ve yaşlandırma",
        "Risk aşımı",
        "Cari bakiyeleri",
        "Ödeme sözleri",
        "Satış ve alış",
        "KDV özeti",
        "Faturalanmamış irsaliyeler",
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
      section("Belge serileri", ["Belge serisi ekle"]),
      section("Cihazlar"),
      ...["Örnek veri", "Yedekleme", "Lisans"].map((name) => section(name)),
    ],
    tasks: [
      {
        name: "G1 Yeni müşteriye 3 satırlı fatura kes, yazdır",
        budget: { clicks: 10 },
        start: { menu: "Bugün" },
        run: async (page) => {
          const p = asPage(page);
          await button("Fatura kes")(page);
          await p.getByRole("combobox", { name: /Cari/ }).click();
          await p.getByRole("option", { name: "Yeni cari ekle" }).click();
          await p
            .getByRole("dialog")
            .getByRole("textbox", { name: "Ad" })
            .fill("Lale Büfe");
          await p
            .getByRole("dialog")
            .getByRole("button", { name: "Kaydet" })
            .click();
          const line = p.getByRole("combobox", { name: /Satır ekle/ });
          await p.getByRole("dialog").waitFor({ state: "detached" });
          for (const name of ["Bulgur 5 kg", "Pirinç 5 kg", "Un 25 kg"]) {
            await line.click();
            await p.keyboard.type(name);
            await p.getByRole("option", { name }).first().waitFor();
            await p.keyboard.press("Enter");
            await p.getByRole("row", { name }).waitFor();
          }
          await p.getByRole("button", { name: /^Faturayı kes/ }).click();
          await p.getByText("Ödenmedi").first().waitFor();
          await button("Yazdır")(page);
          await p.getByRole("dialog").waitFor();
        },
      },
      {
        name: "G2 Müşteriden kısmi tahsil et, makbuz bas",
        budget: { clicks: 4 },
        start: card("Cariler", "Nil Pastanesi"),
        run: async (page) => {
          const p = asPage(page);
          await button("Tahsil et")(page);
          await p.getByRole("textbox", { name: "Tutar" }).fill("500");
          await p
            .getByRole("dialog")
            .getByRole("button", { name: "Tahsil et" })
            .click();
          await p.getByRole("button", { name: "Makbuz yazdır" }).click();
          await p.getByRole("dialog").waitFor();
        },
      },
      {
        name: "G3 Veresiye defterine hazır açıklamayla hareket yaz",
        budget: { clicks: 3 },
        start: card("Cariler", "Çınar Kafe"),
        run: async (page) => {
          const p = asPage(page);
          await more("Hızlı hareket")(page);
          await p.getByRole("textbox", { name: "Tutar" }).fill("250");
          await p
            .getByRole("dialog")
            .getByRole("button", { name: "Kaydet" })
            .click();
          await p.getByText(/Çınar Kafe: 250,00 TL borç yazıldı/).waitFor();
        },
      },
      {
        name: "G4 Bir carinin hesap dökümünü PDF al",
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
