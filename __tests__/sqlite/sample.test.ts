import { expect, it } from "vitest";

import {
  defineBookkeepingProgram,
  MODULE_LIST,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { booksSample } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import type { BooksSample } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { SAMPLE } from "../../host/sample";
import { openBooks } from "../support/books";

/** The sums kept beside the ledgers and every row a sample writes into. */
const TABLES = [
  "party_account",
  "party_movement",
  "party_balance",
  "party_open_item",
  "party_allocation",
  "party_note",
  "bookkeeping_reconciliation_letter",
  "bookkeeping_quick_text",
  "product_product",
  "stock_movement",
  "stock_summary",
  "stock_item_total",
  "reminder_task",
  "treasury_account",
  "treasury_category",
  "treasury_movement",
  "treasury_session",
  "commercialdocument_document",
  "commercialdocument_line",
  "commercialdocument_event",
  "commercialdocument_link",
];

it("loads the host's sample with debts, promises and stock, and clears every trace of it", () => {
  const books = openBooks({ sector: { sample: SAMPLE } });
  const counts = () =>
    Object.fromEntries(
      TABLES.map((table) => [
        table,
        books.read<{ rows: number }>(`SELECT COUNT(*) AS rows FROM ${table}`)[0]
          ?.rows,
      ])
    );
  const empty = counts();
  books.call("sample.load");
  // Aydın, Bereket, Çınar, Güneş, Nil and the advance to Elif, which has no day of its own;
  // the third task is the dispatch whose seven days end today.
  expect(books.call("dashboard.today")).toMatchObject({
    receivables: { overdue: { count: 6 } },
    promises: 1,
    tasks: { total: 3 },
    critical: 2,
  });
  // A till holds what it opened with before anything is paid from it.
  for (const { id } of books.list("treasury.account", {})) {
    const { rows } = books.call<{ rows: { kind: string }[] }>(
      "treasury.account.statement",
      { account: id }
    );
    expect(rows.at(-1)).toMatchObject({ kind: "opening" });
  }
  // Goods are on the shelf before the first of them goes out.
  const opened = books.read<{ opened: string; moved: string }>(
    `SELECT MIN(CASE WHEN kind = 'opening' THEN date END) AS opened, MIN(date) AS moved
      FROM stock_movement GROUP BY variant_id`
  );
  expect(opened.length).toBeGreaterThan(0);
  for (const { moved, opened: day } of opened) expect(day).toBe(moved);
  books.call("sample.clear");
  expect(counts()).toEqual(empty);
});

/** The least a program's sample may say: no phone, no bank, nothing beside the first lists. */
const LEAST = {
  regularTag: "Sürekli müşteri",
  cards: [{ name: "Ada Market", kind: "customer", lines: [] }],
  goods: [["Kalem", "Kırtasiye", "adet", 10, 6, 40, null]],
  money: [
    { name: "Kasa", kind: "cash", lira: 500 },
    { name: "Depo kasası", kind: "cash", lira: 0 },
  ],
  categories: [{ name: "Yakıt", kind: "expense" }],
  spent: [{ days: 0, lira: 20, name: "Yakıt", text: "Mazot", from: "Kasa" }],
  bills: [{ days: 2, name: "Ada Market", lines: [["Kalem", 3]] }],
  papers: [
    {
      days: 1,
      name: "Ada Market",
      way: "receive",
      kind: "promissory_note",
      number: "1",
      lira: 30,
      due: 5,
    },
  ],
} satisfies BooksSample;
const SMALL = booksSample({
  ...LEAST,
  dayEnd: { days: 0, missing: 0, note: "" },
  recurring: [
    { name: "Aidat", kind: "invoice", start: 3, lira: 10, of: "Ada Market" },
  ],
});

it("a sample says only what its program needs", () => {
  const books = openBooks({ sector: { sample: SMALL } });
  books.call("sample.load");
  expect(books.list("party.account").map(({ name }) => name)).toEqual([
    "Ada Market",
  ]);
  expect(books.list("schedules.recurring")).toHaveLength(1);
});

it.each([
  ["cariler alone", ["core", "reminders", "party", "shell", "sample"]],
  ["tills and no bills", ["core", "reminders", "party", "treasury", "sample"]],
  ["goods alone", ["core", "catalog", "sample"]],
])("a program of %s takes its part of the sample", (_, modules) => {
  const books = openBooks({
    program: defineBookkeepingProgram({
      id: "small",
      name: "Small",
      glyph: "ledger",
      menu: ["today", "reports"],
      modules: MODULE_LIST.filter((module) => modules.includes(module)),
    }),
    sector: { sample: SMALL },
  });
  books.call("sample.load");
  const written = (table: string) =>
    books.read<{ rows: number }>(`SELECT COUNT(*) AS rows FROM ${table}`)[0]
      ?.rows;
  expect(written("party_account")).toBe(modules.includes("party") ? 1 : 0);
  expect(written("product_product")).toBe(modules.includes("catalog") ? 1 : 0);
  expect(written("treasury_category")).toBe(
    modules.includes("treasury") ? 1 : 0
  );
});

it("a sample uses the lists its program begins with", () => {
  const books = openBooks({
    sector: {
      setup: (call) =>
        call("treasury.category:save", { name: "Yakıt", kind: "expense" }),
      sample: booksSample(LEAST),
    },
  });
  books.call("sample.load");
  expect(books.list("treasury.category")).toHaveLength(1);
});
