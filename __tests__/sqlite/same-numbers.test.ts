// A number said in two places is one number: a tile of Bugün and the list it opens, Vadeler and
// the aging reports, a letter and the lines of its day.
import { expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { agingGaps, everyRow, letterGaps } from "../support/equalities";
import { openBooks } from "../support/books";

const openSample = () => {
  const books = openBooks({ sector: { sample: SAMPLE } });
  books.call("sample.load");
  return books;
};

type Today = {
  today: string;
  debtors: { total: number };
  dues: Record<"receivable" | "payable", { today: number }>;
  promises: number;
  money: number;
  critical: number;
};

it("a tile of Bugün says what the list it opens holds", () => {
  const books = openSample();
  // Something falls due today on both sides, whatever the sample says.
  const [first] = books.list("party.account");
  if (first === undefined) throw new Error("The sample has no cari");
  books.entry(first, 12_300, { side: "debit" });
  books.entry(books.account("Ova", { kind: "supplier" }), 4_500, {
    side: "credit",
  });
  const { critical, debtors, dues, money, promises, today } =
    books.call<Today>("dashboard.today");
  const total = (channel: string, query: object) =>
    books.call<{ total: number }>(channel, query).total;
  expect(debtors.total).toBeGreaterThan(0);
  expect(debtors.total).toBe(total("party.account.debtors", {}));
  for (const side of ["receivable", "payable"] as const) {
    const lines = everyRow<{ open_base: number }>(books, "schedules.due:list", {
      filters: { date: { from: today, to: today }, direction: [side] },
    });
    expect(dues[side].today).toBeGreaterThan(0);
    expect(dues[side].today).toBe(
      lines.reduce((sum, { open_base: lira }) => sum + lira, 0)
    );
  }
  expect(promises).toBeGreaterThan(0);
  expect(promises).toBe(total("reminders.task.list", { promises: true }));
  expect(critical).toBeGreaterThan(0);
  expect(critical).toBe(
    total("catalog.product:list", { filters: { critical: true } })
  );
  expect(money).toBe(
    everyRow<{ balance: number; currency: string; kind: string }>(
      books,
      "treasury.account:list"
    )
      .filter(
        ({ currency, kind }) =>
          currency === "TRY" && ["cash", "bank", "pos"].includes(kind)
      )
      .reduce((sum, { balance }) => sum + balance, 0)
  );
});

it("Vadeler and the aging reports say the same of every cari", () => {
  const books = openSample();
  expect(agingGaps(books)).toEqual([]);
  // Goods paid for and sent back: the supplier owes their price, and it falls due on no day.
  books.later(40);
  expect(agingGaps(books)).toEqual([]);
});

it("a letter of the sample says the balance of its day's lines", () => {
  const books = openSample();
  expect(books.list("party.letter")).not.toEqual([]);
  expect(letterGaps(books)).toEqual([]);
});
