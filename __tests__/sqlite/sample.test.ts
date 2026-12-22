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
  // Aydın, Bereket, Çınar, Güneş and the advance to Elif, which has no day of its own.
  expect(books.call("dashboard.today")).toMatchObject({
    receivables: { overdue: { count: 5 } },
    promises: 1,
    tasks: { total: 2 },
    critical: 2,
  });
  books.call("sample.clear");
  expect(counts()).toEqual(empty);
});
