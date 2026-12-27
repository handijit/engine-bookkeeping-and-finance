// A renamed card is known by its new name on every living record; what is issued, paid or over
// keeps the name of its day. Every cari of the sample is renamed through its own screen's channel,
// then every list, record, read and report is asked for: an old name may come only from `KEPT`.
import { ALL_RECORDS } from "@handijitcom/engine-bookkeeping-and-finance";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { describe, expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { BOOKKEEPING_OPERATIONS } from "../../lib/shared/channels";
import { followFormerNames } from "../../lib/sqlite/card-names";
import { openBooks } from "../support/books";

const TODAY = "2026-12-22";
const YEAR = { from: "2026-01-01", to: "2027-12-31" };
const OVER = ["collected", "paid", "returned", "taken_back"];

/** A place an old name stands in: its channel and path, and the rows it is inside of. */
type Found = {
  readonly at: string;
  readonly value: string;
  readonly inside: readonly Readonly<Record<string, unknown>>[];
};

const isOver = (row: Readonly<Record<string, unknown>>): boolean =>
  OVER.includes(row["status"] as string);
const isIssued = (row: Readonly<Record<string, unknown>>): boolean =>
  (typeof row["state"] === "string" && row["state"] !== "draft") ||
  row["storedStatus"] === "final" ||
  row["storedStatus"] === "cancelled";

/** Where an old name is right, and why. */
const KEPT: readonly (readonly [
  why: string,
  at: RegExp,
  when?: (row: Readonly<Record<string, unknown>>) => boolean,
])[] = [
  [
    "a document as it was issued",
    /^(?:billing\.document[.:]|report billing\.(?:trade|vat|unbilled)\.)/u,
    (row) => isIssued(row) || "type_name" in row,
  ],
  [
    "the dispatch a task tells to invoice, as it was issued",
    /^(?:reminders\.task\.list|dashboard\.today)\..*title$/u,
    ({ kind }) => kind === "billing.unbilled",
  ],
  ["a cheque that is over", /^cheques\.(?:cheque:|view\.)/u, isOver],
  ["a step of a cheque, as its bordro says it", /^cheques\.view\..*events/u],
  ["an endorsement, as it was written", /^cheques\.view\..*endorsements/u],
  [
    "money that moved, as its receipt says it",
    /^(?:treasury\.account\.statement|reconciliation\.(?:suggest|candidates)|report treasury\.movements)\./u,
  ],
];

const openRenamed = () => {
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
  const { call, list, save } = books;
  const customer = books.account("Eski Çınar Kafe");
  const supplier = books.account("Eski Demir Gıda", {
    kind: "supplier",
  });
  const bank = save("treasury.account", { name: "Halkbank", kind: "bank" });
  const paper = (number: string, values: object = {}) => ({
    kind: "cheque",
    number,
    bank: "Akbank",
    due_date: "2027-01-15",
    amount: 100_000,
    ...values,
  });
  const take = (number: string, values: object = {}): string =>
    call<{ ids: string[] }>("cheques.receive", {
      account: customer.id,
      items: [paper(number, values)],
    }).ids[0] as string;
  const move = (id: string, to: string, more: object = {}): void => {
    call("cheques.move", { ids: [id], to, ...more });
  };
  const draft = (): string =>
    call<{ id: string }>("billing.document.write", {
      type: "sales_invoice",
      date: TODAY,
      accountId: customer.id,
      lines: [
        {
          description: "Koli",
          quantity: 10_000,
          unitCode: "C62",
          unitPrice: 1_000_000,
          vatRate: 2_000,
        },
      ],
    }).id;
  const cheques = {
    waiting: take("Y-1"),
    ownDrawer: take("Y-2", { drawer: "Eski Çınar Kafe" }),
    otherDrawer: take("Y-3", { drawer: "Ada Ltd." }),
    collected: take("Y-4", { drawer: "Eski Çınar Kafe" }),
    endorsed: take("Y-5"),
    bounced: take("Y-6"),
    given: call<{ ids: string[] }>("cheques.issue", {
      account: supplier.id,
      items: [paper("Y-7")],
    }).ids[0] as string,
  };
  move(cheques.collected, "collected", { place: bank.id });
  move(cheques.endorsed, "endorsed", { account: supplier.id });
  move(cheques.bounced, "sent_for_collection", { place: bank.id });
  move(cheques.bounced, "bounced", {
    bank_note: "Karşılığı yoktur",
    bank_liability: 0,
  });
  const [plain, byHand, issued] = [draft(), draft(), draft()];
  const world = engine as BookkeepingWorld;
  const { version } = world.documents.get(byHand) as { version: number };
  world.documents.updateDraft(byHand, version, {
    party: { name: "Kafe'nin şubesi" },
  });
  call("billing.invoice.issue", { id: issued, version: 1 });
  const debtor = books.account("Eski Söz Market");
  books.entry(debtor, 50_000);
  save("party.promise", {
    account: debtor.id,
    promised_on: TODAY,
    amount: 10_000,
  });
  call("party.promise.scan");
  /** Every cari by a new name; answers the old ones. */
  const renameAll = (): string[] =>
    list("party.account", { limit: 200 }).map((row, at) => {
      save(
        "party.account",
        { name: `Zyeni${String(at).padStart(3, "0")}` },
        books.get("party.account", row.id)
      );
      return row["name"] as unknown as string;
    });
  return {
    ...books,
    bank,
    byHand,
    cheques,
    customer,
    debtor,
    draft: plain,
    issued,
    renameAll,
    supplier,
    world,
  };
};

type Books = ReturnType<typeof openRenamed>;

/** Everything the program answers, asked as its pages ask it. */
const readAll = (
  { answer, call, list }: Books,
  look: (channel: string, value: unknown) => void
): void => {
  const ids = new Map<string, readonly string[]>();
  for (const { channel = "" } of ALL_RECORDS) {
    const rows = list(channel, { limit: 200 });
    ids.set(
      channel,
      rows.map(({ id }) => id)
    );
    look(`${channel}:list`, rows);
    for (const { id } of rows)
      look(`${channel}:get`, answer(`${channel}:get`, id));
  }
  const refusal = (value: unknown): readonly { field: string }[] | null =>
    typeof value === "object" && value !== null && "ok" in value && !value.ok
      ? ((value as { fields?: { field: string }[] }).fields ?? [])
      : null;
  for (const [channel, access] of Object.entries(BOOKKEEPING_OPERATIONS)) {
    if (access !== "read" || /:(?:list|get)$/u.test(channel)) continue;
    const take = (input?: unknown): boolean => {
      const value = answer(channel, input);
      if (refusal(value) !== null) return false;
      look(channel, value);
      return value !== null && value !== undefined;
    };
    for (const input of [
      undefined,
      {},
      YEAR,
      { period: "2026-12" },
      { limit: 200 },
      { search: "zyeni", limit: 200 },
      { text: "zyeni" },
    ])
      take(input);
    const asked = (refusal(answer(channel, {})) ?? []).map(
      ({ field }) => field
    );
    for (const records of ids.values()) {
      const [first] = records;
      if (first === undefined) continue;
      const form = [
        (id: string): unknown => id,
        ...[...new Set([...asked, "id"])].map((field) => (id: string) => ({
          [field]: id,
          ...YEAR,
        })),
        ...[...new Set([...asked, "id"])].map((field) => (id: string) => ({
          [field]: id,
        })),
      ].find((made) => take(made(first)));
      if (form !== undefined) for (const id of records) take(form(id));
    }
  }
  for (const { reports } of call<{ reports: { id: string }[] }[]>(
    "dashboard.report.list"
  ))
    for (const { id } of reports)
      for (const filters of [undefined, { period: YEAR }, { date: YEAR }])
        look(
          `report ${id}`,
          answer("dashboard.report.page", {
            id,
            request: filters === undefined ? {} : { grouping: null, filters },
          })
        );
};

const oldNamesOf = (books: Books, names: readonly string[]): Found[] => {
  const found: Found[] = [];
  const walk = (at: string, value: unknown, inside: Found["inside"]): void => {
    if (typeof value === "string") {
      if (names.some((name) => value.includes(name)))
        found.push({ at, value, inside });
    } else if (Array.isArray(value))
      for (const each of value) walk(`${at}[]`, each, inside);
    else if (typeof value === "object" && value !== null)
      for (const [key, each] of Object.entries(value))
        walk(`${at}.${key}`, each, [
          ...inside,
          value as Readonly<Record<string, unknown>>,
        ]);
  };
  readAll(books, (channel, value) => {
    walk(channel, value, []);
  });
  return found;
};

describe("a renamed card", () => {
  it("is nowhere by its old name on a record that lives", () => {
    const books = openRenamed();
    const found = oldNamesOf(books, books.renameAll());
    const wrong = found.filter(
      ({ at, inside }) =>
        !KEPT.some(
          ([, where, when]) =>
            where.test(at) && (when === undefined || inside.some(when))
        )
    );
    expect([
      ...new Set(wrong.map(({ at, value }) => `${at}: ${value}`)),
    ]).toEqual([]);
  });

  it("leaves what was written by hand, and what is over, as it is", () => {
    const books = openRenamed();
    const {
      byHand,
      cheques,
      customer,
      debtor,
      draft,
      get,
      issued,
      list,
      save,
    } = books;
    save("party.account", { name: "Yeni Kafe" }, customer);
    save("party.account", { name: "Yeni Market" }, debtor);
    const buyer = (id: string) => get("billing.document", id)["party_name"];
    expect([draft, byHand, issued].map(buyer)).toEqual([
      "Yeni Kafe",
      "Kafe'nin şubesi",
      "Eski Çınar Kafe",
    ]);
    const { collected, given, ownDrawer, otherDrawer, waiting } = cheques;
    expect(
      [waiting, ownDrawer, otherDrawer, collected, given].map((id) => {
        const { drawer, party_name: party } = get("cheques.cheque", id);
        return [party, drawer];
      })
    ).toEqual([
      ["Yeni Kafe", "Yeni Kafe"],
      ["Yeni Kafe", "Yeni Kafe"],
      ["Yeni Kafe", "Ada Ltd."],
      ["Eski Çınar Kafe", "Eski Çınar Kafe"],
      ["Eski Demir Gıda", ""],
    ]);
    const numbers = (channel: string, field: string): unknown[] =>
      list(channel, { search: "yeni kafe", limit: 200 })
        .map((row) => row[field])
        .filter(Boolean);
    expect(numbers("cheques.cheque", "number")).toContain("Y-1");
    expect(numbers("schedules.due", "reference")).toContain("Y-1");
    expect(list("billing.document", { search: "yeni kafe" })).toMatchObject([
      { id: draft },
    ]);
    expect(
      books.call("reminders.task.list", { search: "yeni market" })
    ).toMatchObject({ items: [{ title: "Ödeme sözü: Yeni Market" }] });
    // Issued now, it says the new name for good.
    const { version } = get("billing.document", draft);
    books.call("billing.invoice.issue", { id: draft, version });
    save(
      "party.account",
      { name: "Üçüncü Ad" },
      get("party.account", customer.id)
    );
    expect(buyer(draft)).toBe("Yeni Kafe");
  });

  it("is never issued by its old name from a draft of a period that was closed", () => {
    const { byHand, call, customer, draft, get, issued, refused, save } =
      openRenamed();
    const lock = (): void => {
      call("settings.period.lock", { through: TODAY });
    };
    const draftOf = (id: string) => get("billing.document", id);
    const names = (): unknown[] =>
      [draft, byHand, issued].map((id) => draftOf(id)["party_name"]);
    const kept = { ...draftOf(draft) };
    const before = { ...draftOf(issued) };
    lock();
    save("party.account", { name: "Yeni Kafe" }, customer);
    expect(names()).toEqual([
      "Yeni Kafe",
      "Kafe'nin şubesi",
      "Eski Çınar Kafe",
    ]);
    const { step } = call<{ step: number }>("core.undo.peek");
    call("core.undo", { step });
    expect(names()[0]).toBe("Eski Çınar Kafe");
    save(
      "party.account",
      { name: "Yeni Kafe" },
      get("party.account", customer.id)
    );
    // Its day and its amount stand, the issued one whole; nothing else of it may be written.
    const { date, id, payable, version } = draftOf(draft);
    expect([date, payable]).toEqual([kept.date, kept.payable]);
    expect(draftOf(issued)).toEqual(before);
    expect(
      refused("billing.document:save", { id, version, note: "Kapıya bırakın" })
    ).toMatchObject({ code: "PERIOD_LOCKED" });
    expect(refused("billing.invoice.issue", { id, version })).toMatchObject({
      code: "PERIOD_LOCKED",
    });
    const [held] = call<{ version: number }[]>("settings.period.list");
    call("settings.period.unlock", { version: held?.version });
    call("billing.invoice.issue", { id, version });
    expect(names()).toEqual([
      "Yeni Kafe",
      "Kafe'nin şubesi",
      "Eski Çınar Kafe",
    ]);
  });

  it("goes back with its records when the change is undone", () => {
    const { call, customer, draft, get, save } = openRenamed();
    save("party.account", { name: "Yeni Kafe" }, customer);
    const { step } = call<{ step: number }>("core.undo.peek");
    call("core.undo", { step });
    expect(get("billing.document", draft)["party_name"]).toBe(
      "Eski Çınar Kafe"
    );
  });

  it("is followed by the drafts and drawers of an older file, when the journal proves the name", () => {
    const {
      byHand,
      call,
      cheques,
      customer,
      debtor,
      draft,
      get,
      issued,
      save,
      world,
    } = openRenamed();
    save("party.account", { name: "Yeni Kafe" }, customer);
    save("party.account", { name: "Yeni Market" }, debtor);
    const { db } = world.data;
    // As the version before left them.
    db.exec(`UPDATE commercialdocument_document SET party_name = 'Eski Çınar Kafe', search = 'eski'
        WHERE id = '${draft}';
      UPDATE treasury_cheque SET drawer_name = 'Eski Çınar Kafe' WHERE id = '${cheques.ownDrawer}';
      UPDATE treasury_cheque SET drawer_name = 'Hiç Olmayan Ad' WHERE id = '${cheques.waiting}';
      UPDATE reminder_task SET title = 'Ödeme sözü: Eski Söz Market' WHERE status = 'open'
        AND target_id = '${debtor.id}'`);
    // The draft's day may be in a period closed since.
    call("settings.period.lock", { through: TODAY });
    followFormerNames(db);
    followFormerNames(db);
    expect(
      [draft, byHand, issued].map(
        (id) => get("billing.document", id)["party_name"]
      )
    ).toEqual(["Yeni Kafe", "Kafe'nin şubesi", "Eski Çınar Kafe"]);
    const { collected, ownDrawer, waiting } = cheques;
    expect(
      [ownDrawer, waiting, collected].map(
        (id) => get("cheques.cheque", id)["drawer"]
      )
    ).toEqual(["Yeni Kafe", "Hiç Olmayan Ad", "Eski Çınar Kafe"]);
    expect(
      db
        .prepare("SELECT search FROM commercialdocument_document WHERE id = ?")
        .get(draft)
    ).toMatchObject({ search: expect.stringContaining("yeni kafe") as string });
    expect(
      db
        .prepare("SELECT title FROM reminder_task WHERE target_id = ?")
        .get(debtor.id)
    ).toEqual({ title: "Ödeme sözü: Yeni Market" });
  });
});
