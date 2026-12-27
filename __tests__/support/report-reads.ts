import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { LIST_COUNT_LIMIT } from "@handijitcom/engine-kit";
import { initialValues } from "@handijitcom/report";
import type { ReportDefinition } from "@handijitcom/report";

import type { openBooks } from "./books";
import { addCopies, COPY_ID } from "./copies";

type Books = ReturnType<typeof openBooks>;
type Db = BookkeepingWorld["data"]["db"];

/** The documents every engine's lists and reports are measured over; past them more time is given. */
const SHARED_SCALE = 60_000;
/** One in so many of the papers still waits: a report of what waits looks for few among many. */
const WAITING = 50;
const waits = (yes: string, no: string): string =>
  `CASE WHEN n.value % ${String(WAITING)} = 0 THEN ${yes} ELSE ${no} END`;
/** A day of 2026 for the copy, and a cari's name of its own to be searched by. */
const DAY = "date('2026-01-01', '+' || (n.value % 350) || ' days')";
const SEARCH = "'aydin market 0 ' || n.value";

/** The papers of a large notebook: one of each written through the engine, then copied `count` times. */
const addPapers = (books: Books, db: Db, count: number): void => {
  const { call, save } = books;
  const account = books.account("Evrak Ticaret").id;
  const bank = save("treasury.account", { name: "Ekstre", kind: "bank" });
  const till = save("treasury.account", {
    name: "Gider kasası",
    kind: "cash",
    opening_balance: 1_000_000,
  });
  const rent = save("treasury.category", { name: "Kira" });
  const copy = (
    table: string,
    where: string,
    own: Readonly<Record<string, string>>,
    times = count
  ): void => {
    const { id } = db
      .prepare(`SELECT id FROM ${table} WHERE ${where}`)
      .get() as { id: string };
    addCopies(db, { table, key: "id", id }, times, { id: COPY_ID, ...own });
  };

  const { ids } = call<{ ids: string[] }>("cheques.receive", {
    account,
    items: [
      {
        kind: "cheque",
        number: "1",
        bank: "Akbank",
        due_date: "2026-12-30",
        amount: 40_000,
      },
    ],
  });
  copy("treasury_cheque", `id = '${ids[0] ?? ""}'`, {
    serial_no: "'E' || n.value",
    serial_key: "'E' || n.value",
    due_date: DAY,
    status: waits("t.status", "'collected'"),
    search: SEARCH,
  });

  save("party.promise", { account, promised_on: "2026-12-24", amount: 10_000 });
  copy("party_note", "promise_date IS NOT NULL", {
    contact_id:
      "COALESCE((SELECT c.id FROM party_contact c WHERE c.rowid = n.value), t.contact_id)",
    promise_date: DAY,
    at: `${DAY} || 'T08:00:00.000Z'`,
  });

  const dispatch = call<{ id: string }>("billing.document.write", {
    type: "sales_dispatch",
    date: "2026-12-20",
    accountId: account,
    lines: [
      {
        description: "Koli",
        quantity: 10_000,
        unitCode: "C62",
        unitPrice: 1_000_000,
        vatRate: 2_000,
      },
    ],
  });
  call("billing.invoice.issue", dispatch);
  copy("commercialdocument_document", `id = '${dispatch.id}'`, {
    number: "'E' || n.value",
    date: DAY,
    search: SEARCH,
  });
  // Nothing is left to invoice of a line without a quantity.
  copy("commercialdocument_line", `document_id = '${dispatch.id}'`, {
    document_id: COPY_ID,
    quantity: waits("t.quantity", "0"),
  });

  call("reconciliation.file.import", {
    account: bank.id,
    fileName: "aralik.xlsx",
    rows: [["22.12.2026", "HAVALE", "90,00"]],
    mapping: { date: 0, description: 1, amount: 2 },
    firstRow: 2,
  });
  copy(
    "matching_statement_line",
    "1 = 1",
    {
      line_key: "'E' || n.value",
      date: DAY,
      ignored: waits("0", "1"),
      search: SEARCH,
    },
    count * 5
  );

  const spent = call<{ id: string }>("treasury.quickExpense", {
    account: till.id,
    category: rent.id,
    amount: 12_000,
    vat_rate: 2_000,
  });
  copy(
    "treasury_movement",
    `id = '${spent.id}'`,
    { number: "NULL", date: DAY, search: SEARCH },
    Math.ceil(count / 10)
  );
  db.exec(`UPDATE treasury_balance SET (balance, balance_base) = (SELECT SUM(amount), SUM(amount_base)
    FROM treasury_movement m WHERE m.account_id = treasury_balance.account_id)
    WHERE account_id = '${till.id}'`);
};

type ReportRead = [name: string, limit: number, channel: string, input: object];

/**
 * Every report as a plain list in the order it opens with: as it opens, and over `year` through each
 * of its filters by itself. A page is read by the index of its order, so the few rows a filter keeps
 * may cost the whole history.
 */
const plainReads = (
  { call }: Books,
  {
    documents,
    today,
    year,
  }: {
    readonly documents: number;
    readonly today: string;
    readonly year: object;
  }
): readonly ReportRead[] => {
  const limits =
    documents > SHARED_SCALE
      ? { opens: 2_000, year: 5_000, narrow: 5_000 }
      : { opens: 1_000, year: 3_000, narrow: 1_000 };
  return call<{ reports: { id: string }[] }[]>("dashboard.report.list")
    .flatMap(({ reports }) => reports)
    .flatMap(({ id }) => {
      const { definition } = call<{ definition: ReportDefinition }>(
        "dashboard.report.get",
        { id }
      );
      const { filters: known = [], title } = definition;
      const opens = initialValues(definition, today);
      const wide = Object.fromEntries(
        known
          .filter(({ type }) => type === "dateRange")
          .map(({ key }) => [key, year])
      );
      const narrow = known.flatMap((filter): [string, object][] => {
        switch (filter.type) {
          case "search":
            return [
              [
                "one of many",
                {
                  [filter.key]: id.startsWith("catalog.")
                    ? "urun 7"
                    : "aydin market 0 57",
                },
              ],
            ];
          case "choice":
            return (filter.options ?? []).map(({ label, value }) => [
              label,
              { [filter.key]: value },
            ]);
          case "boolean":
            return [[filter.label, { [filter.key]: true }]];
          default:
            return [];
        }
      });
      const read = (
        words: string,
        limit: number,
        filters: object
      ): ReportRead => [
        `plain ${title}${words}`,
        limit,
        "dashboard.report.page",
        { id, request: { grouping: null, filters: { ...opens, ...filters } } },
      ];
      // One that opens with a year is held to what a year may take.
      const opensWithYear = known.some(
        (filter) => filter.type === "dateRange" && filter.default === "year"
      );
      return [
        read("", opensWithYear ? limits.year : limits.opens, {}),
        ...(Object.keys(wide).length === 0
          ? []
          : [read(", a year", limits.year, wide)]),
        ...narrow.map(([words, filters]) =>
          read(`, ${words}`, limits.narrow, { ...wide, ...filters })
        ),
      ];
    });
};

const DOCUMENT_TYPES = [
  "sales_invoice",
  "purchase_invoice",
  "sales_dispatch",
  "sales_return",
  "proforma",
];
const DOCUMENT_STATES = [
  "draft",
  "issued",
  "invoiced",
  "open",
  "partial",
  "overdue",
  "paid",
  "cancelled",
];
const DOCUMENT_SORTS = ["number", "date", "party_name", "payable"];

/** The list of the documents in each of its orders through each of its filters. */
const documentReads = (
  account: string,
  { documents, month }: { readonly documents: number; readonly month: object }
): readonly ReportRead[] => {
  const read = (words: string, query: object): ReportRead => [
    `papers ${words}`,
    // From the oldest or the cheapest on, all that was paid is passed before the first unpaid one:
    // a history far past `SHARED_SCALE` is given longer.
    documents > SHARED_SCALE && / asc (?:overdue|unpaid)$/u.test(words)
      ? 1_000
      : 300,
    "billing.document:list",
    { limit: 100, countLimit: LIST_COUNT_LIMIT, ...query },
  ];
  const filters: readonly (readonly [string, object])[] = [
    ["", {}],
    ...DOCUMENT_TYPES.map((type) => [` of ${type}`, { type: [type] }] as const),
    ...DOCUMENT_STATES.map(
      (state) => [` ${state}`, { state: [state] }] as const
    ),
    [" unpaid", { state: ["open", "partial", "overdue"] }],
    [" of sales, issued", { type: ["sales_invoice"], state: ["issued"] }],
    [" of a cari", { account: [account] }],
    [" of a month", { date: month }],
    [" without an e-document", { "no-e-document": true }],
  ];
  return filters.flatMap(([words, narrowed]) =>
    DOCUMENT_SORTS.flatMap((field) =>
      ["asc", "desc"].map((direction) =>
        read(`by ${field} ${direction}${words}`, {
          filters: narrowed,
          sort: { field, direction },
        })
      )
    )
  );
};

export { addPapers, documentReads, plainReads };
