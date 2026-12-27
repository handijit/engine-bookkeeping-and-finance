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
import {
  addCopies,
  addDocumentCopies,
  addOldDebts,
  COPY_ID,
} from "../support/copies";

const STATES = [
  ["draft"],
  ["cancelled"],
  ["paid"],
  ["overdue"],
  ["open", "partial", "overdue"],
  ["open", "partial"],
  ["open"],
  ["partial"],
  ["issued", "invoiced"],
  ["issued"],
  ["invoiced"],
  ["issued", "open"],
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
  // Every state but "invoiced" stands in the sample.
  expect(new Set(rows.map(({ state }) => state)).size).toBeGreaterThan(5);
});

/** The same documents in the order asked: by the amount or the number, the newer first of two alike. */
it("puts the documents of every filter in the order asked", () => {
  const { documents } = openSample();
  const whole = documents({}).rows as ({
    number: string | null;
    payable: number;
    date: string;
  } & Page["rows"][number])[];
  const byText = (left: string, right: string): number =>
    left === right ? 0 : left < right ? -1 : 1;
  const filters = [
    {},
    ...STATES.map((state) => ({ state })),
    { type: ["sales_invoice"] },
    { type: ["proforma"], state: ["paid"] },
    { type: ["sales_invoice"], state: ["issued"] },
    { date: { from: "2026-10-01", to: null } },
    { "no-e-document": true },
  ];
  for (const filter of filters) {
    const ids = new Set(
      documents({ filters: filter }).rows.map(({ id }) => id)
    );
    for (const direction of ["asc", "desc"] as const) {
      const turn = direction === "asc" ? 1 : -1;
      const sorted = whole
        .filter(({ id }) => ids.has(id))
        .toSorted(
          (left, right) =>
            turn * (left.payable - right.payable) ||
            byText(right.date, left.date) ||
            byText(left.id, right.id)
        );
      const asked = { filters: filter, sort: { field: "payable", direction } };
      expect(documents(asked)).toMatchObject({
        rows: sorted.map(({ id }) => ({ id })),
        total: ids.size,
      });
      const numbered = documents({
        filters: filter,
        sort: { field: "number", direction },
      });
      expect(new Set(numbered.rows.map(({ id }) => id))).toEqual(ids);
      expect(numbered.total).toBe(ids.size);
    }
  }
});

/** In the order of the caris' names, a document of no cari last both ways, in a short list and a long. */
it("puts the documents in the order of their caris' names", () => {
  const { books, db, documents } = openSample();
  const inOrder = (way: string, where: string): string[] =>
    books
      .read(
        `SELECT doc.id FROM commercialdocument_document doc
          LEFT JOIN party_account a ON a.id = doc.account_id
          LEFT JOIN party_contact c ON c.id = a.contact_id
          WHERE doc.deleted_at IS NULL AND ${where}
          ORDER BY c.id IS NULL, c.name_sort ${way}, c.id ${way}, doc.date DESC, doc.id`
      )
      .map((row) => (row as { id: string }).id);
  const check = (cursors: readonly number[]): void => {
    for (const direction of ["asc", "desc"] as const)
      for (const [filters, where] of [
        [{}, "1"],
        [{ type: ["sales_invoice"] }, "doc.type = 'sales_invoice'"],
        [{ type: ["proforma"] }, "doc.type = 'proforma'"],
      ] as const) {
        const ids = inOrder(direction, where);
        for (const cursor of cursors) {
          const page = documents({
            filters,
            sort: { field: "party_name", direction },
            cursor: String(cursor),
            limit: 60,
          });
          expect(page.rows.map(({ id }) => id)).toEqual(
            ids.slice(cursor, cursor + 60)
          );
          expect(page.total).toBe(ids.length);
        }
      }
  };
  check([0, 5]);
  const [invoice] = documents({ filters: { type: ["sales_invoice"] } }).rows;
  addCopies(
    db,
    { table: "commercialdocument_document", key: "id", id: invoice?.id ?? "" },
    10_100,
    {
      id: COPY_ID,
      number: "printf('KOPYA-%d', n.value)",
      movement_id: "NULL",
      external_ref: "NULL",
      edocument_number: "NULL",
      account_id: `CASE WHEN n.value % 50 > 0 THEN (SELECT a.id FROM (SELECT id,
          ROW_NUMBER() OVER (ORDER BY id) - 1 AS at, COUNT(*) OVER () AS many
          FROM party_account) a WHERE a.at = n.value % a.many) END`,
    }
  );
  check([0, 700, 9_890, 9_930]);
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
  // In the order of the caris' names the count is known before the page is read.
  const named = documents({
    ...asked,
    sort: { field: "party_name", direction: "asc" },
    limit: 1,
    countLimit: 2,
  });
  expect(named).toMatchObject({ total: 2, isTotalCapped: true });
  expect(named.rows).toHaveLength(1);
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
