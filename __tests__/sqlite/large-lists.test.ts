// The lists of a large book are found over a few columns and counted a shorter way. Both must
// say what the slow, plain reading says.
import {
  DUE_LINE_SQL,
  DUE_SQL,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openBooks } from "../support/books";
import { addDocumentCopies, addOldDebts } from "../support/copies";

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
  const worlds: BookkeepingWorld[] = [];
  const books = openBooks({
    sector: {
      sample: SAMPLE,
      operations: (world) => {
        worlds.push(world);
        return {};
      },
    },
  });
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
  const [world] = worlds;
  if (world === undefined) throw new Error("the books did not open");
  return { books, db: world.data.db, documents, third };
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
});

/** A count that stops says how far it went, on every list that is searched or filtered. */
it("counts a long list no further than the screen asks", () => {
  const { books, documents } = openSample();
  const asked = { filters: { state: ["paid", "overdue"] } };
  const { rows, total } = documents(asked);
  expect(total).toBeGreaterThan(2);
  expect(documents({ ...asked, limit: 1, countLimit: 2 })).toMatchObject({
    rows: [{ id: rows[0]?.id }],
    total: 2,
    isTotalCapped: true,
  });
  const owed = { filters: { direction: ["receivable"] } };
  const dues = books.list("schedules.due", owed);
  expect(dues.length).toBeGreaterThan(2);
  expect(
    books.call("schedules.due:list", { ...owed, limit: 1, countLimit: 2 })
  ).toMatchObject({
    rows: [{ id: dues[0]?.id }],
    total: 2,
    isTotalCapped: true,
  });
  const [till] = books.list("treasury.account");
  expect(
    books.call("treasury.movement:list", {
      filters: { account: [till?.id] },
      limit: 1,
      countLimit: 1,
    })
  ).toMatchObject({ total: 1, isTotalCapped: true });
});

it("finds the unpaid documents of a book with many open debts as of a small one", () => {
  const { db, documents } = openSample();
  const states = [["overdue"], ["open", "partial", "overdue"]];
  const others = [
    {},
    { type: ["sales_invoice"] },
    { date: { from: "2026-10-01", to: null } },
    { "no-e-document": true },
  ];
  const asked = states.flatMap((state) =>
    others.map((other) => ({ filters: { state, ...other } }))
  );
  const before = asked.map(documents);
  addOldDebts(db);
  expect(asked.map(documents)).toEqual(before);
  for (const { total } of before) expect(total).toBeGreaterThan(0);
  const [all] = before as [Page];
  expect(all.total).toBeGreaterThan(1);
  // Counted from the debts, the count stops where the screen asks and knows its end.
  const [query] = asked;
  expect(documents({ ...query, limit: 1, countLimit: 1 })).toMatchObject({
    rows: [{ id: all.rows[0]?.id }],
    total: 1,
    isTotalCapped: true,
  });
  expect(
    documents({ ...query, limit: 1, countLimit: all.total })
  ).not.toHaveProperty("isTotalCapped");
  expect(documents({ ...query, cursor: "400" })).toMatchObject({
    rows: [],
    total: all.total,
  });
});

it("finds a document by its number, its running number and its cari", () => {
  const { books, documents } = openSample();
  const [invoice] = documents({}).rows.filter(
    (row) =>
      (row as unknown as { document_type: string }).document_type ===
        "sales_invoice" && row.state !== "draft"
  ) as unknown as { id: string; number: string; party_name: string }[];
  const { id = "", number = "", party_name = "" } = invoice ?? {};
  const running = number.slice(7).replace(/^0+/u, "");
  const ids = (page: Page): string[] => page.rows.map((row) => row.id);
  for (const search of [number, running, party_name])
    expect(ids(documents({ search }))).toContain(id);
  const hits = (text: string): string[] =>
    books
      .call<{ kind: string; id: string }[]>("shell.search", { text })
      .filter(({ kind }) => kind === "document")
      .map((hit) => hit.id);
  expect(hits(number)).toContain(id);
  expect(hits(running)).toContain(id);
  expect(hits(party_name)).toEqual([]);
});

it("finds what more documents carry than the index is asked for", () => {
  const { books, db, documents } = openSample();
  const dues = (search: string): string[] =>
    books.list("schedules.due", { search }).map((due) => due.id);
  const number = String(
    books
      .list("schedules.due", { limit: 200 })
      .find(
        ({ kind, direction }) =>
          kind === "invoice" && direction === "receivable"
      )?.["reference"]
  );
  const [invoice] = documents({ search: number }).rows;
  const before = dues(number);
  expect(before).toHaveLength(1);
  addDocumentCopies(db, invoice?.id ?? "");
  expect(documents({ search: number }).total).toBe(5002);
  expect(dues(number)).toEqual(before);
  // The search of the whole program names only the document whose own number it is.
  const hits = books
    .call<{ kind: string; id: string }[]>("shell.search", { text: number })
    .filter(({ kind }) => kind === "document");
  expect(hits.map(({ id }) => id)).toEqual([invoice?.id]);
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
