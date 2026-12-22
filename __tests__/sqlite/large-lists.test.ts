// The lists of a large book are found over a few columns and counted a shorter way. Both must
// say what the slow, plain reading says.
import {
  DUE_LINE_SQL,
  DUE_SQL,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openBooks } from "../support/books";

const STATES = [
  ["draft"],
  ["cancelled"],
  ["paid"],
  ["overdue"],
  ["open", "partial", "overdue"],
  ["open", "partial"],
  ["issued", "invoiced"],
  ["paid", "overdue"],
];

type Page = { rows: { id: string; state: string }[]; total: number };

const openSample = () => {
  const books = openBooks({ sector: { sample: SAMPLE } });
  books.call("sample.load");
  const documents = (query: object): Page =>
    books.call<Page>("billing.document:list", { limit: 500, ...query });
  // A debt paid whole, one paid in part and one invoice taken back.
  const open = documents({ filters: { state: ["open", "partial", "overdue"] } })
    .rows as {
    id: string;
    document_type: string;
    account: string;
    open_amount: number;
  }[] &
    Page["rows"];
  const [first, second, third] = open.filter(({ document_type }) =>
    document_type.startsWith("sales_invoice")
  );
  const till = books.list("treasury.account")[0]?.id;
  for (const [debt, share] of [
    [first, 1],
    [second, 2],
  ] as const)
    books.call("billing.collect", {
      account: debt?.account,
      amount: Math.floor((debt?.open_amount ?? 0) / share),
      method: "cash",
      place: till,
    });
  return { books, documents, third };
};

it("finds and counts the documents of a state as each document's own state says", () => {
  const { books, documents, third } = openSample();
  books.call("billing.document.cancel", {
    id: third?.id,
    reason: "Yanlış cariye kesildi",
  });
  const { rows, total } = documents({});
  expect(total).toBe(rows.length);
  for (const state of STATES) {
    const expected = rows.filter((row) => state.includes(row.state));
    const found = documents({ filters: { state } });
    expect(found.rows.map(({ id }) => id)).toEqual(
      expected.map(({ id }) => id)
    );
    expect(found.total).toBe(expected.length);
    // A page past the end still says how many there are.
    expect(documents({ filters: { state }, cursor: "400" })).toMatchObject({
      rows: [],
      total: expected.length,
    });
  }
  const paid = rows.filter(({ state }) => state === "paid");
  expect(paid.length).toBeGreaterThan(0);
  // With another filter beside it the paid ones are asked for one by one.
  expect(
    documents({ filters: { state: ["paid"], type: ["sales_invoice"] } }).total
  ).toBeLessThanOrEqual(paid.length);
});

it("reads the same dues over the few columns as over the whole lines", () => {
  const { books } = openSample();
  const columns = "id, direction, account, due_date, open_amount, open_base";
  const whole = books.read(`SELECT ${columns} FROM (${DUE_SQL}) ORDER BY id`);
  expect(whole.length).toBeGreaterThan(5);
  expect(
    books.read(`SELECT ${columns} FROM (${DUE_LINE_SQL}) ORDER BY id`)
  ).toEqual(whole);
});

it("lists the dues of one kind alone", () => {
  const { books } = openSample();
  const all = books.list("schedules.due", { limit: 200 });
  const of = (kind: string): string[] =>
    all.filter((row) => row["kind"] === kind).map(({ id }) => id);
  expect(of("invoice").length).toBeGreaterThan(0);
  for (const kind of ["invoice", "opening"])
    expect(
      books
        .list("schedules.due", { filters: { kind: [kind] }, limit: 200 })
        .map(({ id }) => id)
    ).toEqual(of(kind));
});
