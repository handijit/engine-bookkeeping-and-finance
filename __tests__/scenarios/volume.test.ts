// S16: a notebook of 20,000 cariler, 500,000 documents and 2,000,000 movements. A company of 200
// cariler is written through the engine, then its rows are copied under new ids a hundred times:
// what the lists read is what the engine wrote. Run by hand (`VOLUME=1 npx vitest run volume`);
// its last figures are in README.md.
import { performance } from "node:perf_hooks";

import { addDays } from "@handijitcom/date";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { LIST_COUNT_LIMIT } from "@handijitcom/engine-kit";
import { expect, it } from "vitest";

import { openBooks } from "../support/books";
import { followFormerCards } from "../../lib/sqlite/card-names";
import { addCopies, COPY_ID } from "../support/copies";
import { addPapers, documentReads, plainReads } from "../support/report-reads";

const COMPANY = Number(process.env["VOLUME_COMPANY"] ?? 200);
const COPIES = Number(process.env["VOLUME_COPIES"] ?? 100);
/** Some of the reads only, by a part of their names (`VOLUME_ONLY=bank,report`). */
const ONLY = (process.env["VOLUME_ONLY"] ?? "").split(",");
const DOCUMENTS = 25;
/** The one of a cari's documents that is cancelled some days after it was issued. */
const CANCELLED = 7;
/** What the two reports of the invoices open with. */
const MONTH = { from: "2026-11-01", to: "2026-11-30" };
const YEAR = { from: "2026-01-01", to: "2026-12-31" };
const ENTRIES = 65;
const PAYMENTS = 10;
const NAMES = ["Aydın", "Bereket", "Çınar", "Demir", "Güneş", "İpek", "Şahin"];
const TRADES = ["Market", "Lokanta", "Kafe", "Otel", "Gıda", "Ticaret"];

type Db = BookkeepingWorld["data"]["db"];

/** The tables whose rows are a cari's own; the rest (goods, tills, series) stay one. */
const COPIED = [
  "party_contact",
  "party_account",
  "party_movement",
  "party_allocation",
  "party_balance",
  "party_open_item",
  "party_item_due",
  "commercialdocument_document",
  "commercialdocument_line",
  "commercialdocument_tax",
  "commercialdocument_event",
  "treasury_movement",
  "stock_movement",
];
/** What must differ in each copy beside the ids: names, their search and the numbers. */
const NAMED: Readonly<Record<string, readonly string[]>> = {
  party_contact: [
    "code",
    "code_key",
    "name",
    "name_key",
    "name_sort",
    "search",
  ],
  party_account: ["code", "code_key"],
  commercialdocument_document: [
    "number",
    "party_name",
    "search",
    "external_ref",
  ],
  treasury_movement: ["number", "party_name", "search"],
};

/** Copies the company's rows `COPIES - 1` times; an id's first eight digits name the copy. */
const copyCompany = (db: Db): void => {
  db.exec("CREATE TEMP TABLE own_id (id TEXT PRIMARY KEY) WITHOUT ROWID");
  const columnsOf = (table: string): string[] =>
    (
      db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as {
        name: string;
      }[]
    ).map(({ name }) => name);
  for (const table of COPIED)
    if (columnsOf(table).includes("id"))
      db.exec(`INSERT INTO own_id SELECT id FROM ${table}`);
  const copies = COPIED.filter(
    (table) => db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get() !== undefined
  ).map((table) => {
    const columns = columnsOf(table);
    const values = columns.map((column) => {
      const isId = db
        .prepare(
          `SELECT 1 FROM ${table} WHERE ${column} IN (SELECT id FROM own_id) LIMIT 1`
        )
        .get();
      if (isId !== undefined)
        return `CASE WHEN ${column} IN (SELECT id FROM own_id)
          THEN printf('%08x', ?1) || substr(${column}, 9) ELSE ${column} END`;
      return NAMED[table]?.includes(column) === true
        ? `${column} || ' ' || ?1`
        : column;
    });
    db.exec(`CREATE TEMP TABLE of_${table} AS SELECT * FROM ${table}`);
    return db.prepare(
      `INSERT INTO ${table} (${columns.join(", ")}) SELECT ${values.join(", ")} FROM of_${table}`
    );
  });
  // A line taken back names the later one that did it. Until that one is in, SQLite would look
  // through the whole table for each row written; the copies are whole, as the company is.
  db.exec("PRAGMA foreign_keys = OFF");
  for (let copy = 1; copy < COPIES; copy += 1) {
    db.exec("BEGIN");
    for (const insert of copies) insert.run(copy);
    db.exec("COMMIT");
  }
  db.exec("PRAGMA foreign_keys = ON");
  // The one stock and the one bank hold what every copy moved.
  db.exec(`UPDATE treasury_balance SET (balance, balance_base) = (SELECT SUM(amount), SUM(amount_base)
    FROM treasury_movement m WHERE m.account_id = treasury_balance.account_id)`);
  db.exec(`UPDATE stock_summary SET quantity = (SELECT SUM(m.direction * m.quantity)
    FROM stock_movement m WHERE m.variant_id = stock_summary.variant_id
      AND m.warehouse_id = stock_summary.warehouse_id)`);
};

/** A draft for each cari by its card's old name, and in the journal the rename nothing followed. */
const addRenamed = (books: ReturnType<typeof openBooks>, db: Db): void => {
  const account = books.account("Eski Ad").id;
  const { id } = books.call<{ id: string }>("billing.document.write", {
    type: "sales_invoice",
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
  books.save(
    "party.account",
    { name: "Yeni Ad" },
    books.get("party.account", account)
  );
  const own = `(SELECT a.id FROM party_account a WHERE a.rowid = n.value)`;
  addCopies(
    db,
    { table: "commercialdocument_document", key: "id", id },
    COMPANY * COPIES,
    {
      // The papers' copies have these ids but for the first digit.
      id: `'f' || substr(${COPY_ID}, 2)`,
      account_id: `COALESCE(${own}, t.account_id)`,
      party_name: "'Eski Ad'",
    }
  );
  db.exec(`INSERT INTO data_journal (at, actor_user_id, actor_node_id, table_name, row_id, op,
      version, changes, reason, prev_hash, hash, salt)
    SELECT j.at, j.actor_user_id, j.actor_node_id, j.table_name, c.id, j.op, j.version, j.changes,
      j.reason, j.prev_hash, j.hash || c.id, j.salt
    FROM party_contact c JOIN data_journal j ON j.seq = (SELECT MAX(seq) FROM data_journal
      WHERE table_name = 'party_contact' AND op = 'update')`);
};

/** How many times its limit a read may take with the disk and everything else that runs. */
const SLOWEST = 4;

it.runIf(process.env["VOLUME"] === "1")(
  "answers the lists, the search, a card and the aging of a large notebook in time",
  () => {
    const dayOf = (index: number): string =>
      new Date(Date.UTC(2026, 11, 20 - (index % 360)))
        .toISOString()
        .slice(0, 10);
    const say = (words: string): void => {
      process.stdout.write(`${words}\n`);
    };
    const started = performance.now();
    let engine: BookkeepingWorld | undefined;
    const books = openBooks({
      sector: {
        operations: (world) => {
          engine = world;
          return {};
        },
      },
    });
    const { call, save } = books;
    const bank = save("treasury.account", { name: "Halkbank", kind: "bank" });
    for (let index = 0; index < 40; index += 1)
      save("catalog.product", {
        name: `Ürün ${String(index)}`,
        opening_stock: 900_000_000,
        sale_price: 1_000_000,
      });
    const goods = call<{ variant: string; itemType: string; name: string }[]>(
      "billing.goods.find",
      { limit: 40 }
    );
    for (let index = 0; index < COMPANY; index += 1) {
      const isSupplier = index % 5 === 0;
      const { id: account } = books.account(
        `${NAMES[index % 7] ?? ""} ${TRADES[index % 6] ?? ""} ${String(index)}`,
        {
          kind: isSupplier ? "supplier" : "customer",
          phone: `0533${String(index).padStart(7, "0")}`,
        }
      );
      for (let line = 0; line < DOCUMENTS; line += 1) {
        const item = goods[(index + line) % goods.length];
        const date = dayOf(index + line * 14);
        const draft = call<{ id: string }>("billing.document.write", {
          type: isSupplier ? "purchase_invoice" : "sales_invoice",
          date,
          dueDate: date,
          accountId: account,
          ...(isSupplier ? { externalRef: `T-${String(line)}` } : {}),
          lines: [
            {
              ...(line % 2 === 0
                ? { item: { type: item?.itemType, id: item?.variant } }
                : {}),
              description: item?.name ?? "",
              quantity: 10_000 * (1 + (line % 5)),
              unitCode: "C62",
              unitPrice: 1_000_000,
              vatRate: 2_000,
            },
          ],
        });
        call("billing.invoice.issue", draft);
        if (line === CANCELLED)
          call("billing.document.cancel", {
            id: draft.id,
            date: addDays(date, 3),
            reason: "Yanlış kişiye kesildi",
          });
      }
      const side = isSupplier ? "credit" : "debit";
      for (let line = 0; line < ENTRIES; line += 1)
        call("party.quickMovement", {
          account,
          amount: 1_000 + ((index + line) % 900) * 100,
          side,
          date: dayOf(index + line * 5),
          description: "Toptan gıda",
        });
      // Nine tenths of it is settled, the oldest first.
      const { balance } = call<{ balance: number }>("party.account.state", {
        account,
      });
      for (let line = 0; line < PAYMENTS; line += 1)
        call(isSupplier ? "billing.pay" : "billing.collect", {
          account,
          amount: Math.floor(Math.abs(balance) * 0.09),
          method: "wire_transfer",
          place: bank.id,
          date: dayOf(line * 30),
        });
    }
    const { db } = (engine as BookkeepingWorld).data;
    const plain = books.list("party.account", { limit: 2 });
    copyCompany(db);
    addPapers(books, db, COMPANY * COPIES);
    // One cari is the busy one: a statement of a thousand lines, written into the full file.
    const busiest = books.account("Yoğun Market").id;
    for (let line = 0; line < 1_000; line += 1)
      books.entry(busiest, 1_000 + line, { date: dayOf(line) });
    say(
      `written in ${String(Math.round((performance.now() - started) / 1_000))} s`
    );
    for (const table of COPIED) {
      const { rows } = db
        .prepare(`SELECT COUNT(*) AS rows FROM ${table}`)
        .get() as { rows: number };
      say(`${table}: ${String(rows)}`);
    }
    const limits: readonly [string, number, string, object][] = [
      ["general search", 150, "shell.search", { text: "çınar kafe" }],
      ["search by phone", 150, "shell.search", { text: "05330012345" }],
      [
        "list",
        300,
        "party.account:list",
        { limit: 100, countLimit: LIST_COUNT_LIMIT },
      ],
      [
        "list, searched",
        300,
        "party.account:list",
        { search: "bereket", limit: 100, countLimit: LIST_COUNT_LIMIT },
      ],
      [
        "list by balance",
        300,
        "party.account:list",
        {
          sort: { field: "balance", direction: "desc" },
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        },
      ],
      [
        "overdue list",
        1_000,
        "party.account:list",
        {
          filters: { overdue: true },
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        },
      ],
      ["card", 300, "party.account.state", { account: busiest }],
      [
        "statement of a year",
        1_000,
        "party.account.statement",
        { account: busiest, from: "2026-01-01", to: "2026-12-31" },
      ],
      [
        "dues",
        300,
        "schedules.due:list",
        { limit: 100, countLimit: LIST_COUNT_LIMIT },
      ],
      [
        "dues, searched",
        300,
        "schedules.due:list",
        { search: "bereket", limit: 100, countLimit: LIST_COUNT_LIMIT },
      ],
      [
        "dues of a month",
        300,
        "schedules.due.days",
        { from: "2026-12-01", to: "2026-12-31" },
      ],
      ...Object.entries({
        "": {},
        ", searched": { search: "bereket" },
        ", searched by number": { search: "e777" },
        ", waiting": { filters: { status: ["in_portfolio"] } },
        ", by amount": {
          sort: { field: "amount", direction: "desc" },
          cursor: "10000",
        },
      }).map(([words, query]): [string, number, string, object] => [
        `cheques${words}`,
        300,
        "cheques.cheque:list",
        { limit: 100, countLimit: LIST_COUNT_LIMIT, ...query },
      ]),
      [
        "documents",
        300,
        "billing.document:list",
        { limit: 100, countLimit: LIST_COUNT_LIMIT },
      ],
      [
        "documents, searched",
        300,
        "billing.document:list",
        { search: "bereket", limit: 100, countLimit: LIST_COUNT_LIMIT },
      ],
      [
        "unpaid documents",
        300,
        "billing.document:list",
        {
          filters: { state: ["open", "partial", "overdue"] },
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        },
      ],
      [
        "paid documents",
        1_000,
        "billing.document:list",
        {
          filters: { state: ["paid"] },
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        },
      ],
      [
        "overdue documents",
        300,
        "billing.document:list",
        {
          filters: { state: ["overdue"] },
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        },
      ],
      [
        "money",
        300,
        "treasury.movement:list",
        {
          filters: { account: [bank.id] },
          limit: 100,
          countLimit: LIST_COUNT_LIMIT,
        },
      ],
      [
        "statement of the bank",
        1_000,
        "treasury.account.statement",
        { account: bank.id, limit: 100 },
      ],
      [
        "statement of the bank, its middle",
        1_000,
        "treasury.account.statement",
        { account: bank.id, ...YEAR, offset: 100_000, limit: 100 },
      ],
      [
        "bank report of a month",
        2_000,
        "dashboard.report.page",
        { id: "treasury.movements", request: { filters: { period: MONTH } } },
      ],
      [
        "bank report of a year, by day",
        5_000,
        "dashboard.report.page",
        {
          id: "treasury.movements",
          request: { grouping: "day", filters: { period: YEAR } },
        },
      ],
      [
        "VAT report",
        2_000,
        "dashboard.report.page",
        { id: "billing.vat", request: { filters: { period: MONTH } } },
      ],
      [
        "sales of a year",
        5_000,
        "dashboard.report.page",
        { id: "billing.trade", request: { filters: { period: YEAR } } },
      ],
      [
        "days of a month",
        5_000,
        "dashboard.report.page",
        { id: "dashboard.daily", request: { filters: { period: MONTH } } },
      ],
      [
        "a month's books",
        5_000,
        "accountingExport.check",
        { period: "2026-11" },
      ],
      ["debtors", 1_000, "party.account.debtors", { limit: 100 }],
      ["today", 1_000, "dashboard.today", {}],
      [
        "aging report",
        2_000,
        "dashboard.report.page",
        { id: "party.debtors", request: {} },
      ],
      [
        "creditors report",
        2_000,
        "dashboard.report.page",
        {
          id: "party.creditors",
          request: {},
        },
      ],
      [
        "one movement",
        100,
        "party.quickMovement",
        { account: busiest, amount: 100 },
      ],
      ...documentReads(busiest, {
        documents: COMPANY * COPIES * DOCUMENTS,
        month: MONTH,
      }),
      ...plainReads(books, {
        documents: COMPANY * COPIES * DOCUMENTS,
        today: "2026-12-22",
        year: YEAR,
      }),
    ];
    addRenamed(books, db);
    // As a program just opened reads it: nothing of the file in SQLite's cache.
    books.restart();
    const asked = limits.filter(([name]) =>
      ONLY.some((part) => name.includes(part))
    );
    const slow = asked.filter(([name, limit, channel, input]) => {
      const times = [0, 1, 2].map(() => {
        const at = performance.now();
        const before = process.cpuUsage();
        books.call(channel, input);
        const { system, user } = process.cpuUsage(before);
        return { all: performance.now() - at, own: (system + user) / 1_000 };
      });
      const said = (kind: "all" | "own"): string =>
        times.map((time) => time[kind].toFixed(1)).join(" / ");
      say(
        `${name}: ${said("own")} ms of work (${String(limit)}), ${said("all")} ms in all`
      );
      // Its own work is judged, the first read too; the disk and what else runs are only said.
      // Past four times the limit they are too slow whatever the reason.
      return times.some(({ all, own }) => own > limit || all > limit * SLOWEST);
    });
    // What a card's change and a merge carry to the records that name it, each done once.
    const evrak = books.list("party.account", { search: "evrak ticaret" })[0]
      ?.id as string;
    const rename = (id: string, name: string) => (): void => {
      books.save("party.account", { name }, books.get("party.account", id));
    };
    const [first, second] = plain.map(({ id }) => id) as [string, string];
    const merge = (keep: string, gone: string) => (): void => {
      call("party.duplicates.merge", { keep, merge: gone });
    };
    const unmerge = (account: string) => (): void => {
      const { id } = call<{ id: string }>("party.duplicates.merged", {
        account,
      });
      call("party.duplicates.unmerge", { merge: id });
    };
    const writes: readonly [string, number, () => void][] = [
      ["a card's change", 300, rename(first, "Yeni Çınar")],
      ["a card's change, of 40,000 papers", 1_000, rename(evrak, "Yeni Evrak")],
      ["a merge", 1_000, merge(first, second)],
      ["a merge taken back", 1_000, unmerge(first)],
      ["a merge of 40,000 papers", 30_000, merge(first, evrak)],
      ["a merge of 40,000 papers taken back", 30_000, unmerge(first)],
      [
        "the fourth migration step",
        30_000,
        () => {
          followFormerCards((engine as BookkeepingWorld).data.db);
        },
      ],
    ];
    const done = writes.filter(([name]) =>
      ONLY.some((part) => name.includes(part))
    );
    expect(asked.length + done.length).toBeGreaterThan(0);
    const late = done.filter(([name, limit, run]) => {
      const at = performance.now();
      const before = process.cpuUsage();
      run();
      const { system, user } = process.cpuUsage(before);
      const [all, own] = [performance.now() - at, (system + user) / 1_000];
      say(
        `${name}: ${own.toFixed(1)} ms of work (${String(limit)}), ${all.toFixed(1)} ms in all`
      );
      return own > limit || all > limit * SLOWEST;
    });
    expect([...slow, ...late].map(([name]) => name)).toEqual([]);
  },
  3_600_000
);
