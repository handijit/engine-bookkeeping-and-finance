import { expect, test } from "vitest";

import { openBooks } from "../support/books";

const LIMIT = 2_500_000;

/** A cari near its limit, and what each place that knows the limit says of it. */
const openRisk = () => {
  const books = openBooks();
  const { call, list, state } = books;
  const bank = books.save("treasury.account", { name: "Banka", kind: "bank" });
  const ada = books.account("Ada", { credit_limit: LIMIT });
  books.account("Bora", { credit_limit: LIMIT });
  books.account("Can");
  const report = () =>
    call<{ rows: { values: Record<string, unknown> }[] }>(
      "dashboard.report.page",
      { id: "party.risk", request: { filters: {} } }
    ).rows.map(({ values }) => values);
  return {
    ...books,
    ada,
    bank,
    report,
    /** Over the limit by the page, the check, the list's row, its filter and the report. */
    saysOver: (): readonly boolean[] => [
      state(ada)["exceeded"] === true,
      call<{ exceeded: boolean }>("party.risk.check", { account: ada.id })
        .exceeded,
      call<Record<string, unknown>>("party.account:get", ada.id)[
        "is_over_limit"
      ] === true,
      list("party.account", { filters: { "over-limit": true } }).some(
        ({ id }) => id === ada.id
      ),
      report().some(({ name }) => name === "Ada"),
    ],
    take: (amount: number): string =>
      call<{ ids: [string] }>("cheques.receive", {
        account: ada.id,
        items: [
          {
            kind: "cheque",
            number: "A-1",
            bank: "Banka",
            due_date: "2027-01-15",
            amount,
          },
        ],
      }).ids[0],
    move: (id: string, to: string, more: object = {}) =>
      call("cheques.move", { ids: [id], to, place: bank.id, ...more }),
  };
};
const everywhere = (isOver: boolean) => Array.from({ length: 5 }, () => isOver);

test("an unpaid cheque counts against the limit on the page, in the list and in the report", () => {
  const books = openRisk();
  const { ada, call, entry, saysOver, state } = books;
  entry(ada, 2_400_000);
  const cheque = books.take(600_000);
  // The cheque closed a part of the debt: the balance is 18.000 and the risk still 24.000.
  expect(state(ada)).toMatchObject({ balance: 1_800_000, risk: 2_400_000 });
  expect(saysOver()).toEqual(everywhere(false));

  entry(ada, 315_000, { reason: "Söz verdi" });
  expect(state(ada)).toMatchObject({ balance: 2_115_000, risk: 2_715_000 });
  expect(saysOver()).toEqual(everywhere(true));
  expect(books.report()).toMatchObject([
    {
      name: "Ada",
      balance: 2_115_000,
      papers: 600_000,
      excess: 215_000,
      reason: "Söz verdi",
    },
  ]);

  // Paid at the bank: it is no risk any more.
  books.move(cheque, "sent_for_collection");
  expect(saysOver()).toEqual(everywhere(true));
  books.move(cheque, "collected");
  expect(state(ada)).toMatchObject({ balance: 2_115_000, risk: 2_115_000 });
  expect(saysOver()).toEqual(everywhere(false));
  expect(call("party.risk.check", { account: ada.id })).toMatchObject({
    exceeded: false,
  });
});

test("a dishonoured cheque's debt is counted once", () => {
  const { ada, entry, move, saysOver, state, take } = openRisk();
  entry(ada, 1_500_000);
  const cheque = take(1_500_000);
  expect(state(ada)).toMatchObject({ balance: 0, risk: 1_500_000 });
  move(cheque, "sent_for_collection");
  move(cheque, "bounced", { bank_note: "Karşılığı yoktur", bank_liability: 0 });
  expect(state(ada)).toMatchObject({ balance: 1_500_000, risk: 1_500_000 });
  expect(saysOver()).toEqual(everywhere(false));
  move(cheque, "in_follow_up");
  expect(state(ada)).toMatchObject({ risk: 1_500_000 });
});

test("an invoice asks why by the same sum as the page", () => {
  const books = openRisk();
  const { ada, call } = books;
  books.entry(ada, 2_400_000);
  books.take(2_400_000);
  const { id, version } = call<{ id: string; version: number }>(
    "billing.document.write",
    {
      type: "sales_invoice",
      date: "2026-12-22",
      dueDate: "2026-12-22",
      accountId: ada.id,
      lines: [
        {
          description: "Un",
          quantity: 10_000,
          unitCode: "C62",
          unitPrice: 20_000_000,
          vatRate: 2_000,
        },
      ],
    }
  );
  expect(books.refused("billing.invoice.issue", { id, version })).toMatchObject(
    { fields: [{ field: "reason" }] }
  );
});

test("the lateness letter is offered only for a debt to us whose day has passed", () => {
  const books = openRisk();
  const { ada, entry, later, state } = books;
  const ova = books.account("Ova", { kind: "supplier" });
  entry(ada, 10_000, { due_date: "2026-12-24" });
  entry(ova, 10_000, { side: "credit", due_date: "2026-12-24" });
  expect(state(ada)).toMatchObject({ hasLateDebt: false });
  later(3);
  expect(state(ada)).toMatchObject({ hasLateDebt: true });
  expect(state(ova)).toMatchObject({ hasLateDebt: false });
});
