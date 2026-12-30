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
import { pressedOf } from "./buttons";
import {
  answerDialogs,
  buttonOf,
  daysAgo,
  leaveTo as menu,
  settings,
  typedDay,
  openRow,
  onView,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** The engine's own folder, and the folder of the runs' reports. */
const ROOT = join(import.meta.dirname, "../..");
const REPORTS = join(import.meta.dirname, "../qa-report");
const ENGINE = engineOf(ROOT);

/** qa hands its structural page; the program's page is Playwright's. */
const asPage = (page: QaPage): Page => page as unknown as Page;

const button = (name: string) => (page: QaPage) =>
  buttonOf(asPage(page), name).first().click();

/** Picks an item of a menu button: a record's "Diğer işlemler", a list's "…". */
const more = (name: string) => async (page: QaPage) => {
  const p = asPage(page);
  await onView(p)
    .getByRole("button", { name: /işlemler/ })
    .first()
    .click();
  await p.getByRole("menuitem", { name, exact: true }).click();
};

/** By its name, a count after it or not; "Gelir ve gider" is not "Gelir ve gider türleri". */
const tabOf = (page: QaPage, name: string) =>
  asPage(page).getByRole("tab", {
    name: new RegExp(`^${name}(?!\\s*\\p{L})`, "u"),
  });
const tab = (page: QaPage, name: string) => tabOf(page, name).click();
/** Nobody presses the tab they are on: in a task each press is counted. */
const onTab = async (page: QaPage, name: string): Promise<void> => {
  const found = tabOf(page, name);
  if ((await found.getAttribute("aria-selected")) !== "true")
    await found.click();
};

/** A list on its tab by name: the menu brings it back on the tab it was left on. */
const listAt =
  (list: string, name: string) =>
  async (page: QaPage): Promise<void> => {
    await menu(asPage(page), list);
    await onTab(page, name);
  };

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
  (name: string, isTask = false) =>
  async (page: QaPage): Promise<void> => {
    const p = asPage(page);
    await menu(p, "Kasa ve banka");
    // The bar's "Banka" leaves the list on banks alone; another tab takes that off. A task, whose
    // presses are counted, starts without it.
    if (!isTask) await tab(page, "Gelir ve gider");
    await onTab(page, "Kasa ve bankalar");
    await openRow(p.getByRole("row", { name: new RegExp(name) }).first());
    await p.getByRole("heading", { name }).first().waitFor();
    await onTab(page, "Hareketler");
  };

/** Opens a document from every document, by what its row says; `ready` is what its page shows. */
const document =
  (row: RegExp, ready = "Tutar") =>
  async (page: QaPage): Promise<void> => {
    const p = asPage(page);
    await menu(p, "Faturalar");
    await tab(page, "Tümü");
    await openRow(p.getByRole("row", { name: row }).first());
    // A page left on "Tahsilatlar" waits there; one of a single part has no tabs.
    const first = p.getByRole("tab", { name: "Belge", exact: true });
    const shown = p.getByRole("heading", { name: ready });
    await first.or(shown).first().waitFor();
    if ((await first.count()) > 0) await first.click();
    await shown.first().waitFor();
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
    .filter({ visible: true })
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
    await onTab(page, "Bilgiler");
  };

/** The closing of a month, worked out. */
const closePeriod = async (page: QaPage): Promise<void> => {
  const p = asPage(page);
  await menu(p, "Raporlar");
  await onView(p).getByText("Dönem kapanışı", { exact: true }).click();
  await onTab(page, "Aktarımlar");
  await button("Dönemi kapat ve aktar")(page);
  await p.getByText(/gününe kadar kayıtlar kilitlenir|zaten kilitli/).waitFor();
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

/** The money columns of the tables on view whose right edge stands outside what is seen of them. */
const cutMoney = (page: Page): Promise<string[]> =>
  onView(page)
    .getByRole("table")
    .or(onView(page).getByRole("grid"))
    .evaluateAll((tables) => {
      const said = (cell: Element): string =>
        cell.querySelector("input")?.value ?? cell.textContent?.trim() ?? "";
      return tables.flatMap((table) => {
        let edge = window.innerWidth;
        for (let box = table.parentElement; box; box = box.parentElement)
          if (getComputedStyle(box).overflowX !== "visible")
            edge = Math.min(edge, box.getBoundingClientRect().right);
        const heads = [...table.querySelectorAll("th, [role=columnheader]")];
        const cells = [...table.querySelectorAll("td, [role=gridcell]")];
        return heads.flatMap((head) => {
          const { right, width } = head.getBoundingClientRect();
          const isMoney = cells.some(
            (cell) =>
              Math.abs(cell.getBoundingClientRect().right - right) < 2 &&
              /\d,\d\d( TL| ₺| [A-Z]{3})?( borçlu| alacaklı)?$/.test(said(cell))
          );
          return isMoney && width > 0 && right > edge + 1
            ? [`${said(head)} (${String(Math.round(right - edge))} px)`]
            : [];
        });
      });
    });

const newDocument = async (page: QaPage): Promise<void> => {
  await listAt("Faturalar", "Ödenmemiş")(page);
  await button("Fatura kes")(page);
  await asPage(page).getByRole("combobox", { name: /Cari/ }).waitFor();
};

/** A paper the menu of Faturalar starts. */
const newPaper = (name: string) => ({
  name: `Yeni belge: ${name}`,
  open: async (page: QaPage) => {
    await listAt("Faturalar", "Ödenmemiş")(page);
    await more(name)(page);
  },
});

const report = (name: string) => ({
  name: `Rapor: ${name}`,
  open: async (page: QaPage) => {
    await menu(asPage(page), "Raporlar");
    await onView(asPage(page)).getByText(name, { exact: true }).click();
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
  {
    name: "Bugün: tahsil edilecek",
    open: tile("Bugün tahsil edilecek"),
  },
  { name: "Bugün: ödenecek", open: tile("Bugün ödenecek") },
  { name: "Bugün: ödeme sözleri", open: tile("Günü gelen ödeme sözü") },
  // After the others: the bar's "Alacak" opens this very list, and pressed here it changes nothing.
  { name: "Bugün: borçlular", open: debtorsTile },
  {
    name: "Görevler",
    open: async (page) => {
      await menu(asPage(page), "Bugün");
      await button("Tümü")(page);
    },
  },
  {
    name: "Cariler",
    open: listAt("Cariler", "Müşteriler"),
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
        "Borç yaz",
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
      const p = asPage(page);
      await p.getByRole("heading", { name: "Görevler" }).first().waitFor();
      // The form opens in the page, and its tab keeps it open: the button is not there then.
      const add = buttonOf(p, "Yeni görev");
      if ((await add.count()) > 0) await add.click();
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
    open: listAt("Faturalar", "Ödenmemiş"),
    tabs: [
      "Ödenmemiş",
      "Taslak",
      "Ödenmiş",
      "İrsaliyeler",
      "İptal ve iade",
      "Tümü",
    ],
    dialogs: [{ name: "Süz", open: button("Süz") }],
  },
  {
    name: "Fatura",
    // By its lines: collected from, it is not "Kısmen" any more.
    open: document(/Çınar Kafe.*Filtre kahve, Nakliye/),
    tabs: ["Tahsilatlar"],
    dialogs: [
      { name: "Tahsil et", open: button("Tahsil et") },
      ...["Matbu form no", "İptal et"].map(menuDialog),
      {
        name: "İptal et ve düzelt",
        // Another invoice: the one above is cancelled by then.
        open: async (page) => {
          await document(/Marmara Otel.*Bulgur 5 kg/)(page);
          await more("İptal et ve düzelt")(page);
        },
      },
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
    name: "Yeni belge: Alış faturası gir",
    open: async (page) => {
      await listAt("Faturalar", "Ödenmemiş")(page);
      await button("Alış faturası gir")(page);
    },
  },
  newPaper("İrsaliye kes"),
  // After two screens: its last button issues it, and what the shell still has to be pressed (the
  // bar's figures, shown and hidden) would find no draft to come back to.
  {
    name: "Taslak fatura",
    open: document(/Aydın Market.*Taslak/, "Bilgiler"),
  },
  newPaper("Serbest meslek makbuzu kes"),
  newPaper("Gider pusulası yaz"),
  {
    name: "Ürünler",
    open: listAt("Ürünler", "Ürünler"),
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
      await listAt("Ürünler", "Ürünler")(page);
      await more("Stok sayımı")(page);
    },
    dialogs: [{ name: "Süz", open: button("Süz") }],
  },
  {
    name: "Kasa ve banka",
    open: listAt("Kasa ve banka", "Kasa ve bankalar"),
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
      await onTab(page, "Bilgiler");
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
      await listAt("Kasa ve banka", "Kasa ve bankalar")(page);
      await more("Gün sonu")(page);
    },
  },
  {
    name: "Geçmiş gün sonları",
    open: async (page) => {
      await listAt("Kasa ve banka", "Kasa ve bankalar")(page);
      await more("Geçmiş gün sonları")(page);
    },
  },
  {
    name: "Vadeler",
    open: listAt("Vadeler", "Bu hafta"),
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
      await listAt("Vadeler", "Bu hafta")(page);
      await more("Takvim görünümü")(page);
    },
  },
  {
    name: "Çek ve senet",
    open: listAt("Çek ve senet", "Portföyde"),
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
    name: "Rapor: Dönem kapanışı",
    open: async (page) => {
      await report("Dönem kapanışı").open(page);
      await onTab(page, "Aktarımlar");
    },
    tabs: ["Hesap kodları"],
    dialogs: [
      {
        name: "Dönemi kilitle",
        // The page's menu is on its list; the codes have their own buttons.
        open: async (page: QaPage) => {
          await tab(page, "Aktarımlar");
          await more("Dönemi kilitle")(page);
        },
      },
    ],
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
type Route = NonNullable<QaDefinition["routes"]>[number];
/** `QA_ONLY="Dönemi kapat"`: a screen changed after the full run is tested again by itself. */
const ONLY = process.env["QA_ONLY"]?.split(",");
const ROUTES: Route[] = EVERY_ROUTE.filter(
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
    "treasury.account": async (page) => {
      await menu(asPage(page), "Kasa ve banka");
      await tab(page, "Kasa ve bankalar");
    },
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
        await moneyAccount("Vadesiz TL", true)(page);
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
        await document(/Marmara Otel.*SFT/)(page);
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
const NAMED: Readonly<Record<string, string>> = {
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
/** Where a figure of the bar lands: on its list, whatever it reads that day. */
const FIGURES: readonly (readonly [RegExp, string])[] = [
  // Its figures may be hidden ("•••• gizli").
  [/^(?:Alacak|Borç) [\d−•-]/u, "Cariler"],
  [/^(?:Kasa|Banka) [\d−•-]/u, "Kasa ve banka"],
  [/^Vadesi geçen [\d−•-]/u, "Vadeler"],
];
const TARGETS = new Proxy<Record<string, string>>(NAMED, {
  get: (named, label) =>
    named[String(label)] ??
    FIGURES.find(([begins]) => begins.test(String(label)))?.[1],
});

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
      // A till's balance, a month's difference and its VAT are signed sums, nobody's debt.
      rules: {
        balanceExempt: [
          "Kasa ve banka",
          "Kasa",
          "Banka",
          "Kart",
          "Rapor: Gelir ve gider",
          "Rapor: Gün sonları",
          "Rapor: KDV özeti",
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

/** Reports of a dozen columns, read by scrolling sideways; the first column stays in place. */
const SCROLLED = [
  "Borçlular ve yaşlandırma",
  "Alacaklılar ve yaşlandırma",
  "Çek ve senet portföyü",
  "Karşılıksız evrak",
  "Kasa ve banka hareketleri",
].map((name) => `Rapor: ${name}`);

test("every table shows its last money column in a 1280x720 window", async () => {
  test.setTimeout(20 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 720);
  });
  const cut: string[] = [];
  const look = async (name: string): Promise<void> => {
    await page.waitForTimeout(400);
    for (const column of await cutMoney(page)) cut.push(`${name}: ${column}`);
  };
  const routes: NonNullable<QaDefinition["routes"]> = ROUTES;
  for (const { name, open, tabs = [] } of routes) {
    if (SCROLLED.includes(name)) continue;
    if (typeof open === "function") await open(page as unknown as QaPage);
    else if (typeof open === "object") await menu(page, open.menu);
    await look(name);
    for (const each of tabs as readonly (string | { name: string })[]) {
      const label = typeof each === "string" ? each : each.name;
      await tab(page as unknown as QaPage, label);
      await look(`${name} / ${label}`);
    }
  }
  await app.close();
  expect(cut).toEqual([]);
});

test("every cari's statement shows its balance in a 1280x720 window", async () => {
  test.setTimeout(20 * 60_000);
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 720);
  });
  const list = listAt("Cariler", "Tümü");
  await list(page as unknown as QaPage);
  const rows = onView(page).getByRole("table").locator("tbody tr");
  // The tab says how many there are; until its rows are drawn the tab before it is still counted.
  const said = await tabOf(page as unknown as QaPage, "Tümü").textContent();
  const count = Number(/\d+/.exec(said ?? "")?.[0]);
  expect(count).toBeGreaterThan(10);
  await expect(rows).toHaveCount(count);
  const cut: string[] = [];
  let measured = 0;
  for (let index = 0; index < count; index += 1) {
    await list(page as unknown as QaPage);
    await expect(rows).toHaveCount(count);
    const row = rows.nth(index);
    const name = await row
      .locator("[data-ui-record-link]")
      .first()
      .textContent();
    await openRow(row);
    await onTab(page as unknown as QaPage, "Hesap dökümü");
    await page.waitForTimeout(400);
    measured += await onView(page)
      .getByRole("columnheader", { name: "Bakiye" })
      .count();
    for (const column of await cutMoney(page))
      cut.push(`${String(name)}: ${column}`);
  }
  await app.close();
  expect(cut).toEqual([]);
  // One with no movement at all has no table.
  expect(measured).toBeGreaterThan(count / 2);
});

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

/** The buttons of "Ekstre eşleştirme" use up the offers these windows of it open on. */
const OFFERS = ["Değiştir", "Hepsini onayla"];
const MATCHING = ROUTES.filter(({ name }) => name === "Ekstre eşleştirme");
/** The screens as they are pressed: each of those windows is a screen of its own, on its own sample. */
const PRESSED = [
  ...pressedOf<Route>(
    ROUTES.map((route) =>
      MATCHING.includes(route)
        ? {
            ...route,
            dialogs: route.dialogs?.filter(
              ({ name }) => !OFFERS.includes(name)
            ),
          }
        : route
    )
  ),
  ...MATCHING.flatMap(({ name, open, dialogs = [] }) =>
    dialogs
      .filter((dialog) => OFFERS.includes(dialog.name))
      .map((dialog) => ({
        routes: [
          {
            name: `${name} › ${dialog.name}`,
            open: async (page: QaPage) => {
              if (typeof open === "function") await open(page);
              await dialog.open(page);
            },
          },
        ],
      }))
  ),
];

/** By its first screen: a group more or less leaves the reports of the others where they are. */
const folderOf = ({ routes }: { readonly routes: readonly Route[] }): string =>
  `buttons-${(routes[0]?.name ?? "").replace(/[^\p{L}\d]+/gu, "-")}`;

/** Pressing buttons changes the data: a few screens at a time, each on a sample of its own. */
for (const pressed of PRESSED)
  test(`QA buttons: ${pressed.routes.map(({ name }) => name).join(", ")}`, async () => {
    test.setTimeout(60 * 60_000);
    await gate(folderOf(pressed), ["buttons"], () => pressed);
  });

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
