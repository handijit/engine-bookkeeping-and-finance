import { expect, it } from "vitest";

import { openBooks } from "../support/books";

const open = (limit?: number) => {
  const books = openBooks();
  const ali = books.account(
    "Ali Demir",
    limit === undefined ? {} : { credit_limit: limit }
  );
  const lines = () =>
    books.call<{ rows: { label: string; balance: number }[] }>(
      "party.account.statement",
      { account: ali.id }
    ).rows;
  const charge = (amount: number, more: object = {}) =>
    books.call<{ id: string }>("party.charge", {
      account: ali.id,
      amount,
      ...more,
    }).id;
  return { ali, books, charge, lines };
};

it("writes, corrects and takes back a debt written by hand", () => {
  const { ali, books, charge, lines } = open();
  const debt = charge(25_000, { description: "Eski defterden" });
  expect(lines()).toMatchObject([{ label: "Eski defterden", balance: 25_000 }]);
  books.call("party.charge.change", { debt, amount: 20_000 });
  expect(books.state(ali)).toMatchObject({ balance: 20_000 });
  expect(books.call("party.charge.reverse", { debt })).toMatchObject({
    amount: 20_000,
  });
  expect(books.state(ali)).toMatchObject({ balance: 0 });
  books.call("party.charge.change", { debt, amount: 20_000 });
  expect(books.state(ali)).toMatchObject({ balance: 20_000 });
});

it("opens a corrected debt from its lines, and one taken back from none", () => {
  const { ali, books, charge } = open();
  const debt = charge(25_000, { date: "2026-12-20" });
  const opens = () =>
    books
      .call<{ rows: { document: string; documentId: string }[] }>(
        "party.account.statement",
        { account: ali.id }
      )
      .rows.map(({ document, documentId }) => [document, documentId === debt]);
  books.call("party.charge.change", { debt, amount: 20_000 });
  expect(opens()).toEqual([
    ["bookkeeping.entry", true],
    ["bookkeeping.entry", true],
  ]);
  books.call("party.charge.reverse", { debt });
  expect(opens()).toEqual([
    ["movement", true],
    ["movement", true],
  ]);
});

it("corrects a line the quick movement wrote before", () => {
  const { ali, books } = open();
  books.entry(ali, 5_000, { description: "Nakliye" });
  const { rows } = books.call<{ rows: { documentId: string }[] }>(
    "party.account.statement",
    { account: ali.id }
  );
  const debt = rows[0]!.documentId;
  expect(books.call("party.charge.get", { debt })).toMatchObject({
    amount: 5_000,
    description: "Nakliye",
  });
  books.call("party.charge.change", { debt, amount: 4_000 });
  expect(books.state(ali)).toMatchObject({ balance: 4_000 });
});

it("asks in one word past the limit, and before what was collected goes elsewhere", () => {
  const { ali, books, charge } = open(10_000);
  const input = { account: ali.id, amount: 15_000 };
  expect(books.refused("party.charge", input)).toMatchObject({
    details: { accept: "over_limit" },
  });
  const debt = charge(15_000, { accept: ["over_limit"] });
  books.call("billing.collect", {
    account: ali.id,
    amount: 12_000,
    method: "cash",
  });
  expect(books.refused("party.charge.reverse", { debt })).toMatchObject({
    details: { accept: "collected" },
  });
  books.call("party.charge.reverse", { debt, accept: ["collected"] });
  expect(books.state(ali)).toMatchObject({ balance: -12_000 });
});

it("refuses a day to come, a foreign account and a debt that is not there", () => {
  const { ali, books, charge } = open();
  expect(
    books.refused("party.charge", {
      account: ali.id,
      amount: 1_000,
      date: "2026-12-23",
    })
  ).toMatchObject({ code: "INVALID", fields: [{ field: "date" }] });
  const abroad = books.account("Hans", { currency: "EUR" });
  expect(
    books.refused("party.charge", { account: abroad.id, amount: 1_000 })
  ).toMatchObject({ code: "INVALID" });
  expect(books.state(ali)).toMatchObject({ balance: 0 });
  const debt = charge(1_000);
  books.call("party.charge.reverse", { debt });
  expect(books.refused("party.charge.reverse", { debt })).toMatchObject({
    code: "NOT_FOUND",
  });
  const nothing = { debt: "01890000-0000-7000-8000-000000000000" };
  for (const [channel, input] of [
    ["party.charge.change", { ...nothing, amount: 1_000 }],
    ["party.charge.reverse", nothing],
  ] as const)
    expect(books.refused(channel, input)).toMatchObject({ code: "NOT_FOUND" });
  expect(books.state(ali)).toMatchObject({ balance: 0 });
});
