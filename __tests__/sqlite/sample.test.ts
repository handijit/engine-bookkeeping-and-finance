import { expect, it } from "vitest";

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
  books.call("sample.clear");
  expect(counts()).toEqual(empty);
});
