// "Geri al" keeps its word wherever a screen offers it: every one the sample's own records offer is
// pressed, and every operation that names what it is called when taken back is done and taken back,
// after which the file holds what it held.
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openBooks } from "../support/books";

const openSample = () => {
  const books = openBooks({ sector: { sample: SAMPLE } });
  books.call("sample.load");
  return books;
};
type Books = ReturnType<typeof openSample>;

/** The live rows of every table, without the marks of their last write. */
const kept = ({ read }: Books): Readonly<Record<string, unknown>> => {
  const tables = read<{ name: string }>(
    `SELECT DISTINCT t.name FROM sqlite_master t, pragma_table_info(t.name) c
      WHERE t.type = 'table' AND c.name = 'deleted_at' ORDER BY t.name`
  );
  return Object.fromEntries(
    tables.map(({ name }) => [
      name,
      read(`SELECT * FROM ${name} WHERE deleted_at IS NULL ORDER BY id`).map(
        (row) => ({ ...row, updated_at: null, version: null })
      ),
    ])
  );
};

const first = (books: Books, record: string, query: object = {}) => {
  const [row] = books.list(record, query);
  if (row === undefined) throw new Error(`the sample has no ${record}`);
  return row;
};
const cari = (books: Books): string =>
  first(books, "party.account", { search: "Aydın Market" }).id;
const task = (books: Books) =>
  books.call<{ id: string; version: number }>("reminders.task.add", {
    title: "Ara",
  });
const lineOf = (books: Books) =>
  first(books, "reconciliation.line", { filters: { state: ["waiting"] } });
const ignore = (books: Books): string => {
  const { id, version } = lineOf(books);
  books.call("reconciliation.ignore", {
    line: id,
    version,
    reason: "Bizim değil",
  });
  return id;
};
const issued = (books: Books): string =>
  first(books, "billing.document", {
    filters: { state: ["open"], type: ["sales_invoice"] },
  }).id;
const lock = (books: Books) =>
  books.call<{ version: number }>("settings.period.lock", {
    through: "2026-10-31",
  });

const draft = ({ call }: Books, accountId: string) =>
  call<{ id: string }>("billing.document.write", {
    type: "sales_invoice",
    date: "2026-12-22",
    accountId,
    lines: [
      {
        description: "Nakliye",
        quantity: 10_000,
        unitCode: "C62",
        unitPrice: 1_000_000,
        vatRate: 2_000,
      },
    ],
  });
const rule = (books: Books, latePct: number): unknown =>
  books.call("schedules.rule.save", {
    version: books.call<{ version: number | null }>("schedules.rule.get")
      .version,
    earlyPct: 0,
    earlyMinDays: 0,
    latePct,
    graceDays: 0,
  });
/** The rent of the month, whose day has come. */
const planned = (books: Books) => {
  books.later(10);
  books.call("schedules.recurring.run");
  return first(books, "schedules.due", { search: "Dükkân kirası" });
};

type Case = {
  readonly before: (books: Books) => unknown;
  readonly run: (books: Books, prepared: never) => unknown;
};
/** What stands before, and what is done and taken back; `run` is given what `before` answered. */
const taken = <T>(
  before: (books: Books) => T,
  run: (books: Books, prepared: T) => unknown
): Case => ({ before, run: run as Case["run"] });
const onTask = (channel: string, before = task): Case =>
  taken(before, ({ call }, { id, version }) => call(channel, { id, version }));

const CASES: Readonly<Record<string, Case>> = {
  "schedules.postpone": taken(
    (books) =>
      first(books, "schedules.due", {
        filters: { kind: ["invoice"], state: ["overdue"] },
      }),
    ({ call }, { id }) =>
      call("schedules.postpone", {
        id,
        dueDate: "2027-02-01",
        reason: "Söz verdi",
      })
  ),
  "schedules.planned.skip": taken(planned, ({ call }, { id }) =>
    call("schedules.planned.skip", { id })
  ),
  "schedules.rule.save": taken(
    () => null,
    (books) => rule(books, 200)
  ),
  "schedules.lateCharge.draft": taken(
    (books) => {
      rule(books, 200);
      return cari(books);
    },
    ({ call }, account) => call("schedules.lateCharge.draft", { account })
  ),
  "party.note.add": taken(cari, ({ call }, account) =>
    call("party.note.add", { account, text: "Aradı" })
  ),
  "party.note.remove": taken(
    (books) =>
      books.call<{ id: string; version: number }>("party.note.add", {
        account: cari(books),
        text: "Aradı",
      }),
    ({ call }, { id, version }) => call("party.note.remove", { id, version })
  ),
  "party.letter.respond": taken(
    (books) =>
      first(books, "party.letter", { filters: { response: ["pending"] } }),
    ({ call }, { id, version }) =>
      call("party.letter.respond", { id, version, response: "agreed" })
  ),
  "settings.period.lock": taken(() => null, lock),
  "settings.period.unlock": taken(lock, ({ call }, { version }) =>
    call("settings.period.unlock", { version })
  ),
  "reminders.task.add": taken(() => null, task),
  "reminders.task.complete": onTask("reminders.task.complete"),
  "reminders.task.cancel": onTask("reminders.task.cancel"),
  "reminders.task.reopen": onTask("reminders.task.reopen", (books) => {
    const { id, version } = task(books);
    return books.call("reminders.task.complete", { id, version });
  }),
  "billing.document.write": taken(cari, draft),
  "billing.document.discount": taken(
    (books) => draft(books, cari(books)).id,
    ({ call }, id) =>
      call("billing.document.discount", { id, discount: { rate: 1_000 } })
  ),
  "billing.document.copy": taken(issued, ({ call }, id) =>
    call("billing.document.copy", { id })
  ),
  "billing.document.convert": taken(
    (books) =>
      first(books, "billing.document", {
        filters: { type: ["sales_dispatch"] },
      }).id,
    ({ call }, id) => call("billing.document.convert", { ids: [id] })
  ),
  "billing.invoice.return": taken(issued, ({ call }, id) =>
    call("billing.invoice.return", { id })
  ),
  "billing.invoice.eDocument": taken(issued, ({ call }, id) =>
    call("billing.invoice.eDocument", { id, number: "ABC2026000000001" })
  ),
  "billing.invoice.formNo": taken(issued, ({ call }, id) =>
    call("billing.invoice.formNo", { id, number: "A-104" })
  ),
  "billing.dispatch.number": taken(
    (books) =>
      first(books, "billing.document", {
        filters: { type: ["sales_dispatch"] },
      }).id,
    ({ call }, id) =>
      call("billing.dispatch.number", { id, number: "IRS2026000000007" })
  ),
  "reconciliation.ignore": taken(() => null, ignore),
  "reconciliation.restore": taken(ignore, (books, line) =>
    books.call("reconciliation.restore", {
      line,
      version: books.get("reconciliation.line", line).version,
    })
  ),
  "accountingExport.codes.save": taken(
    ({ call }) =>
      call<{ code: string; side: string; type: string }[]>(
        "accountingExport.codes"
      ).slice(0, 3),
    ({ call }, lines) =>
      call("accountingExport.codes.save", {
        items: lines.map(({ code, side, type }) => ({
          code,
          side,
          type,
          value: "999.01",
        })),
      })
  ),
  "core.document.choices.save": taken(
    ({ call }) =>
      call<{ choices: object }>("core.document.choices", null).choices,
    ({ call }, choices) =>
      call("core.document.choices.save", {
        ...choices,
        logo: false,
        note: "Teşekkür ederiz",
      })
  ),
  "catalog.stock.settings": taken(
    (books) => first(books, "catalog.product", { search: "Bulgur" }).id,
    ({ call }, product) =>
      call("catalog.stock.settings", { product, critical: 70_000 })
  ),
};

it.each(Object.entries(CASES))(
  "%s leaves nothing when it is taken back",
  (_name, { before, run }) => {
    const books = openSample();
    const prepared = before(books) as never;
    const was = kept(books);
    run(books, prepared);
    expect(kept(books)).not.toEqual(was);
    books.call("core.undo");
    expect(kept(books)).toEqual(was);
  }
);

const LIB = resolve(import.meta.dirname, "../../lib/sqlite/modules");
it("is tried above for every operation that names it", () => {
  const named = readdirSync(LIB).flatMap((file) =>
    readFileSync(resolve(LIB, file), "utf8")
      .split(/\n {4,6}(?=")/)
      .filter((part) => /\n {6,8}undo: "/.test(part))
      .map((part) => part.slice(1, part.indexOf('"', 1)))
  );
  expect(named.sort()).toEqual(Object.keys(CASES).sort());
});

// The screens' own "Geri al" writes a counter-line: offered on a record, it is not refused there.
describe("what the sample's records offer", () => {
  // Each by itself: a till emptied by the ones before it rightly refuses to pay out. In four parts,
  // for each opens a sample of its own.
  it.each([0, 1, 2, 3])(
    "every movement of a till or a bank, part %i",
    (part) => {
      const ids = openSample()
        .read<{ id: string }>(
          "SELECT id FROM treasury_movement WHERE deleted_at IS NULL"
        )
        .map(({ id }) => id);
      let pressed = 0;
      for (const at of ids.keys()) {
        if (at % 4 !== part) continue;
        const { answer, call, read } = openSample();
        const { id } = read<{ id: string }>(
          "SELECT id FROM treasury_movement WHERE deleted_at IS NULL"
        )[at]!;
        const view = () =>
          call<{ undo: unknown }>("treasury.movement.view", { id });
        if (view().undo === null) continue;
        expect(
          answer("treasury.movement.takeBack", {
            id,
            reason: "Yanlış yazılmış",
          })
        ).not.toMatchObject({ ok: false });
        expect(view()).toMatchObject({ undo: null });
        pressed += 1;
      }
      expect(pressed).toBeGreaterThan(2);
    }
  );

  it("every step of every cheque and note, down to its entry", () => {
    const { answer, list } = openSample();
    let pressed = 0;
    for (const { id } of list("cheques.cheque", { limit: 200 }))
      for (let status: unknown = ""; status !== null; pressed += 1) {
        const given = answer<{ ok?: boolean; status: unknown }>(
          "cheques.takeBack",
          { id, reason: "Yanlış" }
        );
        expect(given).not.toMatchObject({ ok: false });
        status = (given as { value?: { status: unknown } }).value
          ? (given as unknown as { value: { status: unknown } }).value.status
          : given.status;
      }
    expect(pressed).toBeGreaterThan(list("cheques.cheque").length);
  });

  it("every line of stock written by hand", () => {
    const { answer, call, list } = openSample();
    for (const { id: product } of list("catalog.product", { limit: 200 })) {
      const lines = call<{
        rows: { source: { canReverse: boolean; movement: string } | null }[];
      }>("catalog.stock.movements", { product });
      for (const { source } of lines.rows)
        if (source?.canReverse === true)
          expect(
            answer("catalog.stock.reverse", { movement: source.movement })
          ).not.toMatchObject({ ok: false });
    }
  });

  it("a movement just written to a cari", () => {
    const books = openSample();
    const account = cari(books);
    const state = () => books.call("party.account.state", { account });
    const was = state();
    const line = books.call("party.quickMovement", { account, amount: 5_000 });
    books.call("party.movement:remove", line);
    expect(state()).toEqual(was);
  });
});
