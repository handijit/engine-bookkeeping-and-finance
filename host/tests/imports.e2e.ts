// Every file the program takes, as a CSV and as an Excel file, through the built host to its end:
// the row stands in its list, and "Geri al" takes it out again.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { writeXlsx } from "@handijitcom/data/sheet";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import {
  answerDialogs,
  daysAgo,
  menu,
  settings,
  typedDay,
  openRow,
  onView,
  buttonOf,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** A cell; a day as `[year, month, day]`, typed as text in the CSV and as a date in Excel. */
type Cell = string | number | readonly [number, number, number];

const desk = mkdtempSync(join(tmpdir(), "desk-"));

const csv = (name: string, rows: readonly (readonly Cell[])[]): string => {
  const path = join(desk, `${name}.csv`);
  const lines = rows.map((cells) =>
    cells
      .map((cell) => (typeof cell === "object" ? typedDay(cell) : String(cell)))
      .join(";")
  );
  writeFileSync(path, `\uFEFF${lines.join("\r\n")}\r\n`);
  return path;
};

const xlsx = (
  name: string,
  [headers = [], ...rows]: readonly (readonly Cell[])[]
): string => {
  const path = join(desk, `${name}.xlsx`);
  writeFileSync(
    path,
    writeXlsx([
      {
        name: "Sayfa1",
        columns: headers.map((header, index) => ({
          header: String(header),
          ...(Array.isArray(rows[0]?.[index]) ? { kind: "date" as const } : {}),
        })),
        rows: rows.map((cells) =>
          cells.map((cell) =>
            typeof cell === "object"
              ? new Date(Date.UTC(cell[0], cell[1] - 1, cell[2]))
              : cell
          )
        ),
      },
    ])
  );
  return path;
};

const button = (scope: Page | Locator, name: string) => buttonOf(scope, name);
const tab = (page: Page, name: string) =>
  page.getByRole("tab", { name: new RegExp(`^${name}( \\d+)?$`) }).click();
/** Closes the notices, so that the next file's are not taken for the last one's. */
const clearNotices = async (page: Page): Promise<void> => {
  const notices = page.getByRole("region", { name: "Bildirimler" });
  for (const close of await notices
    .getByRole("button", { name: /kapat/i })
    .all())
    await close.click({ timeout: 2_000 }).catch(() => undefined);
  await expect(notices.getByRole("status")).toHaveCount(0, { timeout: 15_000 });
};
const row = (page: Page, name: RegExp) => page.getByRole("row", { name });

type Kind = {
  /** The record as the import page names it. */
  readonly label: string;
  readonly rows: readonly (readonly Cell[])[];
  /** Opens where it is seen. */
  readonly open: (page: Page) => Promise<void>;
  /** The row that is there after the import and is not after "Geri al". */
  readonly seen: RegExp;
};

const KINDS: readonly Kind[] = [
  {
    label: "Cariler",
    rows: [
      ["Ünvan", "Cari türü", "Telefon", "Önceki borcu"],
      ["Çağlar Şarküteri", "Müşteri", "0532 444 55 66", 1250],
    ],
    open: async (page) => {
      await menu(page, "Cariler");
      await tab(page, "Müşteriler");
    },
    seen: /Çağlar Şarküteri.*1\.250,00/,
  },
  {
    label: "Cari hareketleri",
    rows: [
      ["Cari", "Tarih", "Yön", "Tutar", "Açıklama"],
      ["Aydın Market", daysAgo(0), "Borç", 432, "Eski defterden"],
    ],
    open: async (page) => {
      await menu(page, "Cariler");
      await openRow(row(page, /Aydın Market/).first());
      await tab(page, "Hesap dökümü");
    },
    seen: /Eski defterden.*432,00/,
  },
  {
    label: "Kasa ve banka",
    rows: [
      ["Hesap adı", "Tür", "Açılış bakiyesi"],
      ["Çarşı kasası", "Kasa", 750],
    ],
    open: async (page) => {
      await menu(page, "Kasa ve banka");
      await tab(page, "Kasa ve bankalar");
    },
    seen: /Çarşı kasası.*750,00/,
  },
  {
    label: "Gelir ve gider",
    rows: [
      ["Kasa", "Tarih", "Tür", "Kategori", "Tutar", "Açıklama"],
      ["Merkez kasa", daysAgo(0), "Gider", "Yakıt", 85, "Şoför yakıtı"],
    ],
    open: async (page) => {
      await menu(page, "Kasa ve banka");
      await tab(page, "Gelir ve gider");
    },
    seen: /Şoför yakıtı.*85,00/,
  },
  {
    label: "Ürünler",
    rows: [
      ["Ürün adı", "Stok kodu", "Satış fiyatı", "KDV", "Açılış miktarı"],
      ["Çırağan sabunu", "ÇS-1", 45, 20, 12],
    ],
    open: (page) => menu(page, "Ürünler"),
    seen: /Çırağan sabunu.*45,00/,
  },
];

test("every kind of list comes from a CSV and an Excel file", async () => {
  test.setTimeout(240_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });

  for (const { label, open, rows, seen } of KINDS)
    for (const write of [csv, xlsx])
      await test.step(`${label}, ${write === csv ? "CSV" : "Excel"}`, async () => {
        const path = write("liste", rows);
        await answerDialogs(app, { open: path, save: path });
        await settings(page, "İçe ve dışa aktarma");
        await button(page, "İçe aktarmayı başlat").click();
        await onView(page).getByText(label, { exact: true }).first().click();
        await button(page, "Dosya seç").click();
        await expect(
          page.getByText(/· 1 satır/).filter({ visible: true })
        ).toBeVisible();
        await button(page, "İleri").click();
        await button(page, "İleri").click();
        await expect(
          page.getByText(/1 yeni kayıt eklenecek/).filter({ visible: true })
        ).toBeVisible();
        await button(page, "İçe aktar").click();
        const notice = page
          .getByRole("region", { name: "Bildirimler" })
          .getByRole("status")
          .filter({ hasText: "İçe aktarıldı: 1 yeni" });
        await expect(notice).toBeVisible();
        await open(page);
        await expect(row(page, seen)).toBeVisible();
        await button(notice, "Geri al").click();
        await expect(
          page
            .getByText("İçe aktarma geri alındı: 1 kayıt")
            .filter({ visible: true })
        ).toBeVisible();
        // On the screen that is open: a row that stays until the user leaves and comes back is a
        // record that is no longer there.
        await expect(row(page, seen)).toHaveCount(0);
        await expect(page.getByRole("row").first()).toBeVisible();
        await clearNotices(page);
      });

  for (const write of [csv, xlsx])
    await test.step(`a bank's file, ${write === csv ? "CSV" : "Excel"}`, async () => {
      const path = write("ekstre", [
        ["Tarih", "Açıklama", "Tutar"],
        [daysAgo(0), "HAVALE ÇAĞLA ŞEN", 321],
      ]);
      await answerDialogs(app, { open: path, save: path });
      await menu(page, "Kasa ve banka");
      await tab(page, "Kasa ve bankalar");
      await openRow(row(page, /Vadesiz TL/).first());
      await tab(page, "Ekstre eşleştirme");
      await button(page, "Ekstre yükle").click();
      await button(page, "Dosya seç").click();
      await button(page, "İleri").click();
      await button(page, "İleri").click();
      await button(page, "Satırları al").click();
      await expect(row(page, /ÇAĞLA ŞEN/)).toBeVisible();
      await button(
        page.getByRole("region", { name: "Bildirimler" }),
        "Geri al"
      ).click();
      await expect(
        page.getByText(/Ekstre geri alındı: 1 satır/).filter({ visible: true })
      ).toBeVisible();
      await expect(row(page, /ÇAĞLA ŞEN/)).toHaveCount(0);
      await clearNotices(page);
    });
  await app.close();
});
