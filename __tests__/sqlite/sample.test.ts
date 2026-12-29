import { expect, it } from "vitest";

import {
  ALL_RECORDS,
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
  // The third task is the dispatch whose seven days end today.
  expect(books.call("dashboard.today")).toMatchObject({
    debtors: { total: 8 },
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

/** The own till, cari and money of a company beside its sample. */
const ownBooks = (books: ReturnType<typeof openBooks>) => {
  const till = books.save("treasury.account", {
    name: "Dükkan kasası",
    kind: "cash",
    opening_balance: 10_000,
  });
  const cari = books.account("Kendi Müşterim", { opening_balance: 50_000 });
  books.call("billing.collect", {
    account: cari.id,
    amount: 20_000,
    method: "cash",
    place: till.id,
  });
  return { till, cari };
};

it("loads beside a till the company opened and took money into, and goes without touching it", () => {
  const books = openBooks({ sector: { sample: SAMPLE } });
  const { cari, till } = ownBooks(books);
  const own = () => ({
    till: books.get("treasury.account", till.id)["balance"],
    cari: books.state(cari)["balance"],
    sessions: books.read(
      `SELECT * FROM treasury_session WHERE account_id = '${till.id}'`
    ),
  });
  const before = own();
  for (let round = 0; round < 2; round += 1) {
    books.call("sample.load");
    expect(own()).toEqual(before);
    books.call("sample.clear");
    expect(own()).toEqual(before);
    expect(books.list("party.account").map(({ id }) => id)).toEqual([cari.id]);
  }
});

it("keeps what the company's own money leans on when the sample goes", () => {
  const books = openBooks({ sector: { sample: SAMPLE } });
  books.call("sample.load");
  const cari = books.account("Kendi Müşterim", { opening_balance: 50_000 });
  const till = books
    .list("treasury.account")
    .find((row) => row["kind"] === "cash");
  books.call("billing.collect", {
    account: cari.id,
    amount: 20_000,
    method: "cash",
    place: till?.id,
  });
  // An invoice of its own, of the sample's goods and to the sample's cari.
  const [buyer] = books.list("party.account", { search: "güneş" });
  books.entry(buyer?.id ?? "", 7_500);
  books.call("sample.clear");
  expect(books.state(cari)).toMatchObject({ balance: 30_000 });
  expect(books.get("treasury.account", till?.id ?? "")).toMatchObject({
    balance: 20_000,
  });
  expect(books.state(buyer as never)).toMatchObject({ balance: 7_500 });
  expect(books.list("party.account")).toHaveLength(2);
  // The books go on: the till takes money and is counted.
  books.call("billing.collect", {
    account: cari.id,
    amount: 5_000,
    method: "cash",
    place: till?.id,
  });
  expect(books.read("PRAGMA foreign_key_check")).toEqual([]);
});

it("leaves the file as it was before the sample, a year later too", () => {
  const books = openBooks({ sector: { sample: SAMPLE } });
  /** Every row of every table but the journal, which forgets nothing. */
  const file = () =>
    Object.fromEntries(
      books
        .read<{ name: string }>(
          `SELECT name FROM sqlite_schema WHERE type = 'table'
            AND name <> 'data_journal' AND name NOT LIKE '%fts%'`
        )
        .map(({ name }) => [
          name,
          books
            .read(`SELECT * FROM "${name}"`)
            .map((row) => ({ ...(row as object), updated_at: null })),
        ])
    );
  const before = file();
  books.call("sample.load");
  books.later(365);
  // What the first screens bring up to date as they are read.
  books.call("dashboard.today");
  books.list("schedules.recurring");
  books.list("schedules.due");
  books.call("sample.clear");
  expect(file()).toEqual(before);
});

type Said = { readonly ok: boolean; readonly message?: string };
/** What the page is told: a refusal thrown is one answered, as app-kit's guard hands it on. */
const answerOf = (
  books: ReturnType<typeof openBooks>,
  channel: string,
  input: object
): Said => {
  try {
    return books.answer<Said>(channel, input);
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
};

it("a copy of any sample record is written or refused in a sentence", () => {
  const books = openBooks({ sector: { sample: SAMPLE } });
  books.call("sample.load");
  let copied = 0;
  for (const { channel, fields } of ALL_RECORDS) {
    if (channel === undefined) continue;
    for (const row of books.list(channel, { limit: 30 })) {
      const values = Object.fromEntries(
        Object.entries(fields)
          .filter(([, { readOnly }]) => readOnly !== true)
          .map(([name]) => [name, (row as Record<string, unknown>)[name]])
      );
      const said = answerOf(books, `${channel}:save`, {
        ...values,
        id: null,
        version: null,
      });
      expect(said.ok ? channel : said.message).toMatch(/^[a-z_.]+$|[.!?]$/u);
      expect(said.message ?? "").not.toMatch(/constraint/iu);
      copied += 1;
    }
  }
  expect(copied).toBeGreaterThan(40);
});
