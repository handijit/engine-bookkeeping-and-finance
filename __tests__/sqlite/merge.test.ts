import { DatabaseSync } from "node:sqlite";

import {
  auditPartyMerge,
  findPartyReferences,
} from "@handijitcom/domain-party/testing";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { describe, expect, it, vi } from "vitest";
import { SAMPLE } from "../../host/sample";
import { openBooks } from "../support/books";
import { packHistory } from "../support/copies";

/** What wrote a row is a document or a plan of the engine, never a card. */
const SOURCES = [
  "billingschedule_accrual.source_id",
  "billingschedule_charge.base_id",
  "billingschedule_due_override.source_id",
  "billingschedule_plan.source_id",
  "billingschedule_schedule.source_id",
  "commercialdocument_document.origin_id",
  "commercialdocument_line.origin_id",
  "stock_reservation.source_id",
  "treasury_deposit.source_id",
  "treasury_expected_receipt.source_id",
  "treasury_movement.source_id",
];

/** The columns a merge leaves as they are, each with why. */
const EXEMPT = {
  ...Object.fromEntries(
    SOURCES.map((column) => [column, "the document that wrote it, not a card"])
  ),
  "print_job.source_id": "the queue's history names the paper printed",
  "access_scope_assignment.value_id": "the programs have no users",
  "treasury_account.owner_id": "a till is the company's own, never a card's",
};

/** Every row of every table as it stands, without what a write counts by itself. */
const rowsOf = ({
  data,
}: BookkeepingWorld): Readonly<Record<string, readonly string[]>> => {
  const all = (sql: string) =>
    data.db.prepare(sql).all() as Record<string, unknown>[];
  // What was joined in the ledger is written again: its rows are compared by what they say.
  const LEDGER = /^party_(movement|allocation|open_item|item_due)$/;
  const tables = all(
    `SELECT name FROM sqlite_master WHERE type = 'table'
      AND sql NOT LIKE 'CREATE VIRTUAL%' AND name NOT LIKE '%_fts%'
      AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'data_%'`
  ).map(({ name }) => String(name));
  const kept = Object.fromEntries(
    tables
      .filter((name) => !LEDGER.test(name))
      .map((name) => [
        name,
        all(`SELECT * FROM ${name}`)
          .map((row) =>
            JSON.stringify(row, (key, value: unknown) =>
              key === "updated_at" || key === "version" ? undefined : value
            )
          )
          .sort(),
      ])
  );
  const live = all(
    `SELECT m.account_id, m.date, m.due_date, m.kind, m.side, m.amount, m.source_type,
        m.reference, m.description, m.origin, COALESCE(o.open_amount, 0) AS open, d.due_on
      FROM party_movement m LEFT JOIN party_open_item o ON o.movement_id = m.id
      LEFT JOIN party_item_due d ON d.movement_id = m.id AND d.deleted_at IS NULL
      WHERE m.reversal_of IS NULL AND m.reversed_by IS NULL`
  )
    .map((row) => JSON.stringify(row))
    .sort();
  return { ...kept, live };
};

describe("two cards made one", () => {
  it("moves every column that names a card, in every module of the chain", () => {
    const seen: BookkeepingWorld[] = [];
    openBooks({
      sector: {
        operations: (world) => {
          seen.push(world);
          return {};
        },
      },
    });
    const { data, party } = seen[0] as BookkeepingWorld;
    const audit = auditPartyMerge({
      data,
      party,
      exempt: EXEMPT,
    });
    expect(audit.problems).toEqual([]);
    expect(audit.checked.length).toBeGreaterThan(20);
  });

  it("leaves one card with everything both had", () => {
    let engine: BookkeepingWorld | undefined;
    const books = openBooks({
      sector: {
        operations: (world) => {
          engine = world;
          return {};
        },
      },
    });
    const keep = books.account("Yılmaz Ticaret", {
      phone: "0532 111 22 33",
      opening_balance: 100_000,
    });
    const gone = books.account("Yılmaz Tic.", {
      phone: "0532 111 22 33",
      opening_balance: 50_000,
    });
    expect(
      books.call("party.duplicates.find", {
        name: "YILMAZ TİC",
        phone: "05321112233",
        exclude: gone.id,
      })
    ).toMatchObject([{ id: keep.id, name: "Yılmaz Ticaret" }]);

    books.entry(gone, 25_000, { description: "Mal" });
    books.entry(gone, 60_000, { side: "credit" });
    books.save("party.promise", {
      account: gone.id,
      promised_on: "2026-12-24",
      amount: 10_000,
    });
    books.call("party.note.add", { account: gone.id, text: "Sabah aransın" });
    books.save("party.letter", { account: gone.id, as_of: "2026-12-22" });
    books.call("reminders.task.add", {
      title: "Ara",
      due_date: "2026-12-23",
      target: { type: "party.account", id: gone.id },
    });

    const contact = String(books.state(gone)["contact"]);
    expect(
      books.call("party.duplicates.merge", {
        keep: keep.id,
        merge: gone.id,
        reason: "Aynı firma",
      })
    ).toEqual({ account: keep.id, name: "Yılmaz Ticaret" });

    expect(books.state(keep)).toMatchObject({ balance: 115_000 });
    expect(
      books.list("party.promise", { filters: { account: [keep.id] } })
    ).toHaveLength(1);
    expect(
      books.list("party.letter", { filters: { account: [keep.id] } })
    ).toHaveLength(1);
    expect(
      books.call("party.account.notes", { account: keep.id })
    ).toHaveLength(1);
    expect(books.list("party.account")).toHaveLength(1);
    const { db } = (engine as BookkeepingWorld).data;
    expect(findPartyReferences(db, gone.id)).toEqual([]);
    expect(findPartyReferences(db, contact)).toEqual([]);
  });

  it("makes them two again, every row and balance as it was", () => {
    let engine: BookkeepingWorld | undefined;
    const books = openBooks({
      sector: {
        sample: SAMPLE,
        operations: (world) => {
          engine = world;
          return {};
        },
      },
    });
    books.call("sample.load");
    const world = engine as BookkeepingWorld;
    const caris = books.list("party.account", { limit: 200 });
    const merged = (account: string) =>
      books.call<{ id: string; name: string } | null>(
        "party.duplicates.merged",
        { account }
      );
    // Each of the sample's caris, with its documents, cheques, promises and letters, goes and returns.
    const [keep, ...others] = caris as [(typeof caris)[0], ...typeof caris];
    for (const gone of others) {
      const before = rowsOf(world);
      books.call("party.duplicates.merge", { keep: keep.id, merge: gone.id });
      const last = merged(keep.id);
      expect(last?.name).toBe(gone["name"]);
      expect(
        books.call("party.duplicates.unmerge", { merge: last?.id })
      ).toEqual({ account: gone.id, name: gone["name"] });
      expect(rowsOf(world)).toEqual(before);
      expect(merged(keep.id)).toBeNull();
    }
  });

  // The journal of more than ninety days ago lies in compressed blocks, no longer in its table.
  it.each([
    ["after the merge", false],
    ["before the merge and after it", true],
  ])(
    "gives each its late charge and its day, packed %s",
    (_, isPackedFirst) => {
      let engine: BookkeepingWorld | undefined;
      const books = openBooks({
        sector: {
          operations: (world) => {
            engine = world;
            return {};
          },
        },
      });
      const world = engine as unknown as BookkeepingWorld;
      const { account, call, later, list } = books;
      call("schedules.rule.save", {
        version: null,
        earlyPct: 0,
        earlyMinDays: 0,
        latePct: 300,
        graceDays: 0,
      });
      const [keep, gone] = [
        account("Ada", { opening_balance: 1_000_000 }),
        account("Ada Ltd.", { opening_balance: 600_000 }),
      ];
      // Both are charged for a month; the one that goes is given a new day besides.
      later(30);
      for (const { id } of [keep, gone]) {
        const draft = call<{ id: string }>("schedules.lateCharge.draft", {
          account: id,
        });
        const { document } = call<{ document: { version: number } }>(
          "billing.document.view",
          draft
        );
        call("billing.invoice.issue", { ...draft, version: document.version });
      }
      const debt = list("schedules.due").find(
        ({ open_amount: open }) => Number(open) === 600_000
      );
      call("schedules.postpone", { id: debt?.id, dueDate: "2027-09-30" });
      later(20);
      const owed = () => ({
        rows: rowsOf(world),
        // Of what each is charged next; how much grows with the days alone.
        charges: [keep, gone].map(({ id }) =>
          call<{ lines: { baseId: string; open: number }[] }>(
            "schedules.lateCharge.suggest",
            { account: id }
          ).lines.map(({ baseId, open }) => [baseId, open])
        ),
      });
      const before = owed();
      if (isPackedFirst) packHistory(world);
      call("party.duplicates.merge", { keep: keep.id, merge: gone.id });
      later(100);
      packHistory(world);
      call("party.duplicates.unmerge", {
        merge: call<{ id: string }>("party.duplicates.merged", {
          account: keep.id,
        }).id,
      });
      expect(owed()).toEqual(before);
    }
  );

  it("gives back every column that names a card, in every module of the chain", () => {
    let engine: BookkeepingWorld | undefined;
    openBooks({
      sector: {
        operations: (world) => {
          engine = world;
          return {};
        },
      },
    });
    const { data, party } = engine as BookkeepingWorld;
    let tried = 0;
    const books = () => {
      // The reminders' inbox is rebuilt from its rules; these books keep none.
      return { ...rowsOf(engine as BookkeepingWorld), reminder_item: [] };
    };
    // The audit writes a row in each column and merges; here each merge is taken back at once, and
    // a row that did not return stops it with the column's name.
    const { checked, problems } = auditPartyMerge({
      data,
      exempt: EXEMPT,
      party: {
        accounts: party.accounts,
        contacts: {
          ...party.contacts,
          merge: (input) => {
            const before = books();
            const done = party.contacts.merge(input);
            party.contacts.unmerge({ mergeId: input.mergeId });
            expect(books()).toEqual(before);
            tried += 1;
            return done;
          },
        },
      },
    });
    expect(problems).toEqual([]);
    expect(tried).toBeGreaterThanOrEqual(checked.length);
  });

  it("passes a month closed before the merge or since, and leaves its figures", () => {
    let engine: BookkeepingWorld | undefined;
    const books = openBooks({
      sector: {
        sample: SAMPLE,
        operations: (world) => {
          engine = world;
          return {};
        },
      },
    });
    books.call("sample.load");
    const world = engine as BookkeepingWorld;
    const closed = () =>
      world.data.db
        .prepare(
          `SELECT id, date, due_date, kind, side, amount, amount_base, currency, reversed_by
             FROM party_movement WHERE date <= '2026-12-31' ORDER BY id`
        )
        .all();
    const merge = (keep: string, gone: string) =>
      books.call("party.duplicates.merge", { keep, merge: gone });
    const unmerge = (keep: string) =>
      books.call("party.duplicates.unmerge", {
        merge: books.call<{ id: string }>("party.duplicates.merged", {
          account: keep,
        }).id,
      });
    // The sample's caris, and two that both have a devir in the month.
    const keep = books.account("Yılmaz", { opening_balance: 50_000 });
    const twin = books.account("Yılmaz Ticaret", { opening_balance: 30_000 });
    const others = books
      .list("party.account", { limit: 200 })
      .filter(({ id }) => id !== keep.id && id !== twin.id);
    const before = rowsOf(world);
    const figures = closed();

    merge(keep.id, twin.id);
    expect(books.get("party.account", keep.id)).toMatchObject({
      opening_balance: 80_000,
      balance: 80_000,
    });
    books.later(20);
    books.call("settings.period.lock", { through: "2026-12-31" });
    unmerge(keep.id);
    const rows = { ...rowsOf(world), access_period_lock: [] };
    expect({ ...before, access_period_lock: [] }).toEqual(rows);

    for (const gone of [twin, ...others]) {
      merge(keep.id, gone.id);
      expect(closed()).toEqual(figures);
      unmerge(keep.id);
      expect({ ...rowsOf(world), access_period_lock: [] }).toEqual(rows);
    }
    expect(closed()).toEqual(figures);
    expect(world.data.journal.verify().ok).toBe(true);
  });

  it("stays one once something was written for the one that stayed", () => {
    const books = openBooks();
    const [keep, gone] = [books.account("Ada"), books.account("Ada Yılmaz")];
    books.call("party.duplicates.merge", { keep: keep.id, merge: gone.id });
    const last = books.call<{ id: string }>("party.duplicates.merged", {
      account: keep.id,
    });
    books.entry(keep, 10_000);
    const refusal = books.refused("party.duplicates.unmerge", {
      merge: last.id,
    });
    expect(refusal?.code).toBe("BLOCKED");
    expect(refusal?.message).toMatch(/hareket/u);
    expect(books.list("party.account")).toHaveLength(1);
    expect(
      books.refused("party.duplicates.unmerge", { merge: "yok" })?.code
    ).toBeDefined();
  });

  describe("with the tasks the day's scans open", () => {
    type Task = {
      id: string;
      version: number;
      kind: string;
      title: string;
      target: { id: string };
    };
    const joined = () => {
      const books = openBooks();
      const keep = books.account("Ada", { opening_balance: 50_000 });
      const gone = books.account("Bora", { opening_balance: 50_000 });
      const promise = (account: string, promised_on: string) =>
        books.save("party.promise", { account, promised_on });
      promise(keep.id, "2026-12-24");
      promise(gone.id, "2026-12-25");
      const dispatch = books.call<{ id: string; version: number }>(
        "billing.document.write",
        {
          type: "sales_dispatch",
          date: "2026-12-22",
          accountId: gone.id,
          lines: [
            {
              description: "Boya",
              quantity: 10_000,
              unitCode: "C62",
              unitPrice: 1_000_000,
              vatRate: 2_000,
            },
          ],
        }
      );
      books.call("billing.invoice.issue", dispatch);
      const { id } = dispatch;
      const scan = () => {
        books.call("party.promise.scan");
        books.call("billing.unbilled.scan");
      };
      const tasks = () =>
        books
          .call<{ items: Task[] }>("reminders.task.list", {})
          .items.sort((a, b) => a.title.localeCompare(b.title, "tr"));
      const merge = () =>
        books.call("party.duplicates.merge", { keep: keep.id, merge: gone.id });
      const unmerge = () => ({
        merge: books.call<{ id: string }>("party.duplicates.merged", {
          account: keep.id,
        }).id,
      });
      const whose = () =>
        tasks().map(({ target, title }) => [title, target.id]);
      return { books, gone, keep, id, merge, scan, tasks, unmerge, whose };
    };

    it("gives each its own, whether they were opened before or since", () => {
      const { books, gone, id, keep, merge, scan, unmerge, whose } = joined();
      merge();
      books.later(5);
      scan();
      books.call("party.duplicates.unmerge", unmerge());
      const own = [
        ["Faturası kesilecek irsaliye", id],
        ["Ödeme sözü: Ada", keep.id],
        ["Ödeme sözü: Bora", gone.id],
      ];
      const seen = () =>
        whose().map(([title, target]) => [
          String(title).replace(/(irsaliye): .*/u, "$1"),
          target,
        ]);
      expect(seen()).toEqual(own);
      expect(String(whose()[0]?.[0])).toMatch(/Bora$/u);

      const before = whose();
      merge();
      scan();
      books.call("party.duplicates.unmerge", unmerge());
      expect(whose()).toEqual(before);
      // The next morning finds nothing more to open or close.
      scan();
      expect(whose()).toEqual(before);
    });

    // Guard: every promise of the file was scanned again, minutes long in a large one.
    it("looks at the two cards alone when they part", () => {
      const { books, merge, scan, unmerge, whose } = joined();
      const other = books.account("Can", { opening_balance: 50_000 });
      books.save("party.promise", {
        account: other.id,
        promised_on: "2026-12-24",
      });
      merge();
      books.later(5);
      books.call("party.duplicates.unmerge", unmerge());
      expect(whose().map(([title]) => title)).toEqual([
        "Ödeme sözü: Ada",
        "Ödeme sözü: Bora",
      ]);
      scan();
      expect(whose().map(([title]) => title)).toContain("Ödeme sözü: Can");
    });

    // Guard: each lookup read every task of its kind and every account.
    it("finds a card's tasks and accounts by their indexes", () => {
      const { books, merge, scan, unmerge } = joined();
      const { prepare } = DatabaseSync.prototype;
      const asked = new Set<string>();
      const listening = vi
        .spyOn(DatabaseSync.prototype, "prepare")
        .mockImplementation(function (this: DatabaseSync, sql: string) {
          if (sql.includes("reminder_task WHERE") && !sql.startsWith("EXPLAIN"))
            asked.add(sql);
          return prepare.call(this, sql);
        });
      merge();
      books.later(5);
      scan();
      books.call("party.duplicates.unmerge", unmerge());
      listening.mockRestore();
      const plans = [...asked]
        .filter((sql) =>
          /\bkind = [\s\S]*target_id|target_id[\s\S]*\bkind = /u.test(sql)
        )
        .map((sql) =>
          books
            .read<{ detail: string }>(
              `EXPLAIN QUERY PLAN ${sql}`,
              ...Array.from({ length: sql.split("?").length - 1 }, () => "[]")
            )
            .map(({ detail }) => detail)
            .join("\n")
        );
      expect(plans.length).toBeGreaterThan(2);
      for (const plan of plans) {
        expect(plan).not.toMatch(/SCAN (?:party_account|reminder_task)/u);
        expect(plan).not.toMatch(/reminder_task_kind_idx \(kind=\?\)/u);
      }
    });

    it("stays one once the user answered one of them", () => {
      const { books, merge, scan, tasks, unmerge } = joined();
      merge();
      books.later(5);
      scan();
      const task = tasks().find(({ title }) => title.startsWith("Ödeme"));
      books.call("reminders.task.complete", {
        id: task?.id,
        version: task?.version,
        note: "Arandı",
      });
      expect(books.refused("party.duplicates.unmerge", unmerge())?.code).toBe(
        "BLOCKED"
      );
    });
  });

  it("asks for two different cards", () => {
    const books = openBooks();
    const { id } = books.account("Tek");
    expect(
      books.refused("party.duplicates.merge", { keep: id, merge: id })
    ).toMatchObject({ code: "INVALID", fields: [{ field: "merge" }] });
  });
});
