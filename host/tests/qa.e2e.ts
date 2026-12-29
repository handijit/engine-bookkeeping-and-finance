// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The engine adds its screens, dialogs and tasks (program-docs ux/) here.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  assertQaPassed,
  DEFAULT_ALLOW,
  DEFAULT_TERMS,
  DEFAULT_VIEWPORTS,
  defineQa,
  electronHooks,
  engineOf,
  keepScreenList,
  runQa,
} from "@handijitcom/qa";
import type { CheckGroup, QaDefinition, QaPage } from "@handijitcom/qa";
import { expect, test } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

import { PROGRAM } from "../program";
import {
  answerDialogs,
  daysAgo,
  leaveTo as menu,
  settings,
  typedDay,
  openRow,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** The engine's own folder, and the folder of the runs' reports. */
const ROOT = join(import.meta.dirname, "../..");
const REPORTS = join(import.meta.dirname, "../qa-report");
const ENGINE = engineOf(ROOT);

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
    await openRow(p.getByRole("row", { name: new RegExp(name) }).first());
    await p.getByRole("heading", { name }).first().waitFor();
    if (open !== null) await tab(page, open);
  };

const moneyAccount =
  (name: string) =>
  async (page: QaPage): Promise<void> => {
    const p = asPage(page);
    await menu(p, "Kasa ve banka");
    await openRow(p.getByRole("row", { name: new RegExp(name) }).first());
    await p.getByRole("heading", { name }).first().waitFor();
  };

/** Opens a document from every document, by what its row says; `ready` is what its page shows. */
const document =
  (row: RegExp, ready = "Tutar") =>
  async (page: QaPage): Promise<void> => {
    const p = asPage(page);
    await menu(p, "Faturalar");
    await tab(page, "Tümü");
    await openRow(p.getByRole("row", { name: row }).first());
    await p.getByRole("heading", { name: ready }).first().waitFor();
  };

/** What GİB's file asks of the company, typed once in Ayarlar. */
const companyOf = async (p: Page): Promise<void> => {
  await settings(p, "Firma");
  for (const [name, value] of [
    ["Vergi dairesi", "Kadıköy"],
    ["Vergi no", "1234567890"],
    ["Adres", "Bağdat Caddesi 1"],
    ["İlçe", "Kadıköy"],
    ["İl", "İstanbul"],
  ] as const)
    await p.getByRole("textbox", { name, exact: true }).fill(value);
  await p.getByRole("button", { name: "Kaydet" }).first().click();
  await p
    .getByText(/kaydedildi/)
    .first()
    .waitFor();
};

/** Opens a cheque from all of them, by its number. */
const cheque =
  (number: string) =>
  async (page: QaPage): Promise<void> => {
    const p = asPage(page);
    await menu(p, "Çek ve senet");
    await tab(page, "Tümü");
    await openRow(p.getByRole("row", { name: new RegExp(number) }).first());
    await p.getByRole("tab", { name: /^Geçmiş/ }).waitFor();
  };

/** The closing of a month, worked out. */
const closePeriod = async (page: QaPage): Promise<void> => {
  const p = asPage(page);
  await menu(p, "Raporlar");
  await p
    .getByRole("main")
    .getByText("Dönem kapanışı", { exact: true })
    .click();
  await button("Dönemi kapat ve aktar")(page);
  await p.getByText(/gününe kadar kayıtlar kilitlenir|zaten kilitli/).waitFor();
};
const typeCodes = async (p: Page): Promise<void> => {
  for (const box of await p.getByRole("main").getByRole("textbox").all())
    if ((await box.inputValue()) === "") await box.fill("679");
};

/** A tile of Bugün, pressed: the list it opens. */
const tile =
  (label: string) =>
  async (page: QaPage): Promise<void> => {
    await menu(asPage(page), "Bugün");
    await asPage(page)
      .getByRole("button", { name: new RegExp(`^${label}`) })
      .click();
  };

/** The tile of the debtors says how many the list it opens holds. */
const debtorsTile = async (page: QaPage): Promise<void> => {
  const p = asPage(page);
  await menu(p, "Bugün");
  const box = p.getByRole("button", { name: /^Ödenmemiş alacaklar/ });
  const said = /(\d+) cari/.exec((await box.textContent()) ?? "")?.[1];
  await box.click();
  await p.getByRole("tab", { name: /^Borçlular/, selected: true }).waitFor();
  await expect(p.getByRole("table").locator("tbody tr")).toHaveCount(
    Number(said)
  );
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

/** A bank's account number and the accountant's codes are called what they are. */
const ALLOW = [
  ...DEFAULT_ALLOW,
  // "Hesap dökümü": the statement of a cari or a bank, as traders and banks call the paper.
  /hesap döküm\p{L}*/iu,
  // "Hesap numarası": the number of a bank account.
  /hesap numara\p{L}*/iu,
  // "Hesap kodu": the code of the ledger account a line is posted to; the accountant's own word.
  /hesap kod(u|ları)\p{L}*/iu,
  // "Tekdüzen hesap planı": the official name of the list these codes come from.
  /tekdüzen hesap plan\p{L}*/iu,
];

const folder = mkdtempSync(join(tmpdir(), "qa-files-"));
const SAVED = join(folder, "kaydedilen.xlsx");
/** Five lines the program is sure of: a cari's name and what one of its debts still owes. */
const STATEMENT = join(folder, "ekstre.csv");
writeFileSync(
  STATEMENT,
  [
    "\uFEFFTarih;Açıklama;Tutar",
    ...[
      ["BEREKET LOKANTASI", "9.150,00"],
      ["AYDIN MARKET", "12.750,00"],
      ["NIL PASTANESI", "4.540,96"],
      ["CINAR KAFE", "1.302,90"],
      ["MARMARA OTEL", "3.632,10"],
    ].map(
      ([name, amount]) => `${typedDay(daysAgo(2))};HAVALE ${name};${amount}`
    ),
    "",
  ].join("\n")
);

const EVERY_ROUTE = [
  {
    name: "Bugün",
    open: { menu: "Bugün" },
  },
  { name: "Bugün: borçlular", open: debtorsTile },
  {
    name: "Bugün: tahsil edilecek",
    open: tile("Bugün tahsil edilecek"),
  },
  { name: "Bugün: ödenecek", open: tile("Bugün ödenecek") },
  { name: "Bugün: ödeme sözleri", open: tile("Günü gelen ödeme sözü") },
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
    tabs: [
      "Tedarikçiler",
      "Personel",
      "Borçlular",
      "Borçlu olduklarımız",
      "Tümü",
    ],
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
      ...[
        "Hızlı hareket",
        "Mutabakat mektubu",
        "Bilgileri düzenle",
        "Fatura bilgileri",
        "Limit, vade ve grup",
        "Önceki borç",
        "Başka cari ile birleştir",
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
    tabs: ["Ödenmemiş", "Taslak", "Ödenmiş", "İrsaliyeler", "İptal", "Tümü"],
    dialogs: [{ name: "Süz", open: button("Süz") }],
  },
  {
    name: "Fatura",
    open: document(/Çınar Kafe.*Kısmen/),
    tabs: ["Tahsilatlar"],
    dialogs: [
      { name: "Tahsil et", open: button("Tahsil et") },
      ...["Matbu form no", "İptal et", "İptal et ve düzelt"].map(menuDialog),
    ],
  },
  { name: "Alış faturası", open: document(/Ova Un Sanayi/) },
  {
    name: "İrsaliye",
    open: document(/Marmara Otel.*irsaliye/i),
    dialogs: [menuDialog("İrsaliye numarası")],
  },
  { name: "İptal fatura", open: document(/Güneş Büfe.*İptal/) },
  { name: "Yeni fatura", open: newDocument },
  {
    name: "Taslak fatura",
    open: document(/Aydın Market.*Taslak/, "Bilgiler"),
  },
  {
    name: "Yeni belge: Alış faturası gir",
    open: async (page) => {
      await menu(asPage(page), "Faturalar");
      await button("Alış faturası gir")(page);
    },
  },
  ...["İrsaliye kes", "Serbest meslek makbuzu kes", "Gider pusulası yaz"].map(
    (name) => ({
      name: `Yeni belge: ${name}`,
      open: async (page: QaPage) => {
        await menu(asPage(page), "Faturalar");
        await more(name)(page);
      },
    })
  ),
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
      ...["Fiyat ve vergi", "Stok çıkışı", "Depolar arası aktar", "Sil"].map(
        menuDialog
      ),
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
    open: moneyAccount("Vadesiz TL"),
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
      await moneyAccount("Vadesiz TL")(page);
      await openRow(
        asPage(page).getByRole("row", { name: /Elektrik faturası/ })
      );
      await asPage(page)
        .getByRole("tab", { name: /^Fiş ve belgeler/ })
        .waitFor();
    },
    tabs: ["Fiş ve belgeler"],
    dialogs: [
      {
        name: "Geri al",
        open: (page) =>
          asPage(page).getByRole("button", { name: "Geri al" }).first().click(),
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
  {
    name: "Vadeler",
    open: { menu: "Vadeler" },
    tabs: ["Bugün", "Geciken", "Yaklaşan", "Tekrarlayanlar", "Tümü"],
    dialogs: [
      { name: "Tahsil et", open: button("Tahsil et") },
      menuDialog("Yeni tekrarlayan kayıt"),
      { name: "Süz", open: button("Süz") },
    ],
  },
  {
    name: "Vadeler: geciken",
    open: async (page) => {
      await menu(asPage(page), "Vadeler");
      await tab(page, "Geciken");
    },
    dialogs: [
      { name: "Tahsil et", open: button("Tahsil et") },
      { name: "Ertele", open: button("Ertele") },
    ],
  },
  {
    name: "Vade takvimi",
    open: async (page) => {
      await menu(asPage(page), "Vadeler");
      await more("Takvim görünümü")(page);
    },
  },
  {
    name: "Çek ve senet",
    open: { menu: "Çek ve senet" },
    tabs: ["Tahsilde", "Verilen", "Karşılıksız", "Tümü"],
    dialogs: [
      { name: "Çek ya da senet al", open: button("Çek ya da senet al") },
      { name: "Tahsile ver", open: button("Tahsile ver") },
      menuDialog("Çek ya da senet ver"),
      { name: "Süz", open: button("Süz") },
    ],
  },
  {
    name: "Çek",
    open: cheque("4471833"),
    tabs: ["Geçmiş", "Evrak görseli"],
    dialogs: ["Ciro et", "Teminata ver", "Son adımı geri al"].map(menuDialog),
  },
  {
    name: "Tahsildeki çek",
    open: cheque("7720145"),
    dialogs: ["Karşılıksız çıktı"].map(menuDialog),
  },
  { name: "Verilen senet", open: cheque("V-03") },
  {
    name: "Ekstre eşleştirme",
    open: async (page) => {
      await moneyAccount("Vadesiz TL")(page);
      await tab(page, "Ekstre eşleştirme");
    },
    dialogs: ["Eşleştir", "Değiştir", "Yok say"]
      .map((name) => ({
        name,
        open: button(name),
      }))
      .concat({
        name: "Hepsini onayla",
        open: (page) =>
          asPage(page)
            .getByRole("button", { name: /^Hepsini onayla/ })
            .click(),
      }),
  },
  {
    name: "Ekstre yükleme",
    open: async (page) => {
      await moneyAccount("Vadesiz TL")(page);
      await tab(page, "Ekstre eşleştirme");
      await button("Ekstre yükle")(page);
    },
  },
  listTab("Cariler", "Gruplar", ["Yeni cari grubu"]),
  listTab("Cariler", "Kurallar"),
  listTab("Ürünler", "Gruplar", ["Yeni ürün grubu"]),
  listTab("Ürünler", "Depolar", ["Yeni depo"]),
  listTab("Kasa ve banka", "Gelir ve gider türleri", ["Yeni gelir gider türü"]),
  listTab("Kasa ve banka", "Hazır açıklamalar", ["Yeni hazır açıklama"]),
  listTab("Kasa ve banka", "Eşleştirme kuralları", ["Yeni eşleştirme kuralı"]),
  { name: "Raporlar", open: { menu: "Raporlar" } },
  {
    ...report("Dönem kapanışı"),
    tabs: ["Hesap kodları"],
    dialogs: [menuDialog("Dönemi kilitle")],
  },
  { name: "Dönemi kapat", open: closePeriod },
  ...[
    "Günlük özet",
    "Borçlular ve yaşlandırma",
    "Alacaklılar ve yaşlandırma",
    "Risk aşımı",
    "Cari bakiyeleri",
    "Ödeme sözleri",
    "Vadesi gelen ve geçenler",
    "Çek ve senet portföyü",
    "Karşılıksız evrak",
    "Eşleşmeyen ekstre satırları",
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
  section("Belge seçenekleri"),
  section("Belge serileri", ["Yeni belge serisi"]),
  section("Cihazlar"),
  ...["Örnek veri", "Yedekleme", "Lisans"].map((name) => section(name)),
] satisfies QaDefinition["routes"];
/** `QA_ONLY="Dönemi kapat"`: a screen changed after the full run is tested again by itself. */
const ONLY = process.env["QA_ONLY"]?.split(",");
const ROUTES = EVERY_ROUTE.filter(
  ({ name }) => ONLY === undefined || ONLY.includes(name)
);

/** Every kind of file the program takes, written, found in its list and taken back. */
const IMPORTS = {
  open: async (page) => {
    await settings(asPage(page), "İçe ve dışa aktarma");
    await button("İçe aktarmayı başlat")(page);
  },
  values: {
    "party.movement": {
      account: "Aydın Market",
      date: typedDay(daysAgo(0)),
    },
    "treasury.movement": {
      account: "Merkez kasa",
      category: "Yakıt",
      date: typedDay(daysAgo(0)),
      description: "Şoförün yakıtı",
    },
  },
  names: { "treasury.movement": "description" },
  lists: {
    "party.account": async (page) => {
      await menu(asPage(page), "Cariler");
      await tab(page, "Tümü");
    },
    "party.movement": card("Cariler", "Aydın Market", "Hesap dökümü"),
    "treasury.movement": async (page) => {
      await menu(asPage(page), "Kasa ve banka");
      await asPage(page)
        .getByRole("tab", { name: /^Gelir ve gider( [\d.+]+)?$/ })
        .click();
    },
  },
} satisfies QaDefinition["imports"];

/** The tasks of the program's document, each with how many clicks it may take. */
const tasksOf = (app: ElectronApplication) =>
  [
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
        await openRow(p.getByRole("row", { name: /Aydın Market/ }).first());
        await button("Hesap dökümünü yazdır")(page);
        await p.getByRole("dialog").waitFor();
      },
    },
    {
      name: "G5 Gecikenlere toplu gecikme mektubu yazdır",
      budget: { clicks: 5 },
      start: { menu: "Vadeler" },
      run: async (page) => {
        const p = asPage(page);
        await tab(page, "Geciken");
        for (const name of ["Aydın Market", "Güneş Büfe"])
          await p
            .getByRole("checkbox", { name: new RegExp(`${name}.* seç`) })
            .first()
            .click();
        await p.getByRole("button", { name: /gecikme mektubu/i }).click();
        await p.getByRole("dialog").waitFor();
      },
    },
    {
      name: "G6 Alınan çeki bankaya tahsile ver",
      budget: { clicks: 4 },
      start: { menu: "Bugün" },
      run: async (page) => {
        const p = asPage(page);
        await menu(p, "Çek ve senet");
        await p
          .getByRole("row", { name: /7720146/ })
          .getByRole("button", { name: "Tahsile ver" })
          .click();
        await p
          .getByRole("dialog")
          .getByRole("button", { name: "Tahsile ver" })
          .click();
        await p.getByRole("dialog").waitFor({ state: "detached" });
      },
    },
    {
      name: "G7 Banka ekstresini içe al, 5 satırı eşleştir",
      budget: { clicks: 10 },
      start: async (page) => {
        await answerDialogs(app, { open: STATEMENT, save: SAVED });
        await menu(asPage(page), "Bugün");
      },
      run: async (page) => {
        const p = asPage(page);
        await moneyAccount("Vadesiz TL")(page);
        await tab(page, "Ekstre eşleştirme");
        await button("Ekstre yükle")(page);
        await button("Dosya seç")(page);
        await p.getByText(/ekstre.csv · 5 satır/).waitFor();
        await button("İleri")(page);
        await p.getByText("Sütunlar").first().waitFor();
        await button("İleri")(page);
        await button("Satırları al")(page);
        // The file's five and the sample's four; the one of no cari stays.
        await p.getByRole("button", { name: /^Hepsini onayla/ }).click();
        await p
          .getByRole("alertdialog")
          .or(p.getByRole("dialog"))
          .getByRole("button", { name: "Hepsini onayla" })
          .click();
        await p.getByText(/^9 satır eşleşti/).waitFor();
      },
    },
    {
      name: "G8 Ay sonu dönem kapanışı ve mali müşavir aktarımı",
      budget: { clicks: 4 },
      start: async (page) => {
        await answerDialogs(app, { open: STATEMENT, save: SAVED });
        await menu(asPage(page), "Bugün");
      },
      run: async (page) => {
        await closePeriod(page);
        await typeCodes(asPage(page));
        await button("Kapat ve aktar")(page);
        await asPage(page)
          .getByRole("row", { name: /Excel'i kaydet/ })
          .waitFor();
      },
    },
    {
      name: "G9 Kesilmiş faturayı e-Fatura XML olarak kaydet",
      budget: { clicks: 3 },
      start: async (page) => {
        await answerDialogs(app, { open: STATEMENT, save: SAVED });
        await companyOf(asPage(page));
        await document(/SFT.*Marmara Otel/)(page);
      },
      run: async (page) => {
        await more("e-Fatura XML olarak kaydet")(page);
        await asPage(page)
          .getByText(/kaydedildi/)
          .filter({ visible: true })
          .first()
          .waitFor();
      },
    },
  ] satisfies QaDefinition["tasks"];

/** Where a button lands whose name is not its page's. */
const TARGETS = {
  "Fatura kes": "Satış faturası",
  "Kapat ve aktar": "Dönem kapanışı",
  "Kaydetmeden çık": "Ürünler",
  // A day of the calendar ("Salı 22 Aralık") opens the list of what falls due on it.
  ...Object.fromEntries(
    Array.from({ length: 90 }, (_, index) => {
      const [year, month, day] = daysAgo(45 - index);
      const date = new Date(year, month - 1, day);
      const part = (options: Intl.DateTimeFormatOptions): string =>
        date.toLocaleDateString("tr-TR", options);
      return [
        `${part({ weekday: "long" })} ${part({ day: "numeric", month: "long" })}`,
        "Vadeler",
      ];
    })
  ),
};

/** One part of the gates on a program just opened, with a sample of its own. */
const gate = async (
  folder: string,
  checks: readonly CheckGroup[],
  config: (app: ElectronApplication) => Partial<QaDefinition>
): Promise<void> => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const result = await runQa(
    page,
    defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      engine: ENGINE,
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
      targets: TARGETS,
      routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
      // What a press, a letter or a file does depends on neither theme nor size.
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
      ...config(app),
    }),
    {
      out: join(REPORTS, ONLY === undefined ? folder : `${folder}-only`),
      checks: [...checks],
    }
  );
  await app.close();
  assertQaPassed(result);
};

test("QA: every screen in both themes and sizes", async () => {
  test.setTimeout(60 * 60_000);
  await gate("screens", ["tour"], () => ({
    routes: ROUTES,
    themes: ["light", "dark"],
    viewports: [...DEFAULT_VIEWPORTS.desktop],
  }));
});

test("QA: typing in every dialog", async () => {
  test.setTimeout(60 * 60_000);
  await gate("typing", ["typing"], () => ({ routes: ROUTES }));
});

/** Pressing buttons changes the data: a few screens at a time, each on a sample of its own. */
const GROUP = 8;
for (let from = 0; from < ROUTES.length; from += GROUP) {
  const routes = ROUTES.slice(from, from + GROUP);
  test(`QA buttons: ${routes.map(({ name }) => name).join(", ")}`, async () => {
    test.setTimeout(60 * 60_000);
    await gate(`buttons-${String(from / GROUP)}`, ["buttons"], () => ({
      routes,
    }));
  });
}

test("QA: tasks", async () => {
  test.setTimeout(30 * 60_000);
  await gate("tasks", ["tasks"], (app) => ({ tasks: tasksOf(app) }));
});

test("QA: guided tours and imports", async () => {
  test.setTimeout(30 * 60_000);
  await gate("tours", ["tours", "imports"], () => ({
    // Every tour Yardım lists is walked to its end: a step without its target is a finding.
    tours: {
      open: (page) =>
        asPage(page)
          .getByText("Yardım", { exact: true })
          .filter({ visible: true })
          .first()
          .click(),
    },
    imports: IMPORTS,
  }));
});

// Last: what passed above, for the programs of this engine to leave out of their own runs.
test("QA screen list", () => {
  keepScreenList({
    reports: REPORTS,
    engine: ENGINE,
    program: PROGRAM,
    file: join(ROOT, "qa-screens.json"),
  });
});
