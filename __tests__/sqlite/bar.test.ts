import { BAR_FIGURES } from "@handijitcom/engine-bookkeeping-and-finance";
import { describe, expect, it } from "vitest";

import { PROGRAM } from "../../host/program";
import { SAMPLE } from "../../host/sample";
import { openBooks } from "../support/books";
import { everyRow } from "../support/equalities";

type Line = {
  readonly balance: number;
  readonly currency: string;
  readonly open_base: number;
};

const openSample = () => {
  const books = openBooks({
    program: { ...PROGRAM, bar: BAR_FIGURES.map((id) => ({ id, label: id })) },
    sector: { sample: SAMPLE },
  });
  books.call("sample.load");
  return books;
};

/** A foreign account stands in the list in its own money: it is no part of the lira total. */
const lira = ({ balance, currency }: Line): number =>
  currency === "TRY" ? balance : 0;

/** What each figure's list shows, by the operation and the filter its screen asks with. */
const LISTS = {
  receivable: ["party.account.debtors", {}, lira],
  payable: ["party.account.creditors", {}, (row: Line) => -lira(row)],
  cash: [
    "treasury.account:list",
    { filters: { active: true, kind: ["cash"] } },
    lira,
  ],
  bank: [
    "treasury.account:list",
    { filters: { active: true, kind: ["bank"] } },
    lira,
  ],
  "due-today": [
    "schedules.due:list",
    { filters: { state: ["today"], direction: ["receivable"] } },
    (row: Line) => row.open_base,
  ],
  overdue: [
    "schedules.due:list",
    { filters: { state: ["overdue"], direction: ["receivable"] } },
    (row: Line) => row.open_base,
  ],
} as const;

describe("the bottom bar", () => {
  it("shows for each figure the total of the list it opens", () => {
    const books = openSample();
    // Something due today and something owed to others, whatever the sample says.
    const [first] = books.list("party.account");
    if (first === undefined) throw new Error("The sample has no cari");
    books.entry(first, 12_300, { side: "debit" });
    books.entry(books.account("Ova", { kind: "supplier" }), 4_500, {
      side: "credit",
    });
    const bar = books.call<Record<string, number>>("dashboard.bar");
    for (const id of BAR_FIGURES) {
      const [channel, query, amountOf] = LISTS[id];
      const rows = everyRow<Line>(books, channel, query);
      expect(rows.length, id).toBeGreaterThan(0);
      expect(bar[id], id).toBe(
        rows.reduce((sum, row) => sum + amountOf(row), 0)
      );
    }
  });
});
