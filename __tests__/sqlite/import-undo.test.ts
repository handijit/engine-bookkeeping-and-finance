// An import taken back asks of each record what "Sil" asks: one that is used stays, and says why.
import {
  ALL_RECORDS,
  isImported,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { describe, expect, it, vi } from "vitest";

import { openBooks } from "../support/books";

const TODAY = "2026-12-22";
type Id = { readonly id: string };
type Row = Record<string, never> & { id: string; version: number };

/** Books whose own services the test reaches, for a file an older version wrote. */
const openWorld = () => {
  const inside: { world?: BookkeepingWorld } = {};
  const books = openBooks({
    sector: {
      operations: (world: BookkeepingWorld) => {
        inside.world = world;
        return {};
      },
    },
  } as never);
  return { ...books, engine: inside.world as BookkeepingWorld };
};
type Books = ReturnType<typeof openWorld>;

const invoice = (
  { call }: Books,
  account: string,
  { item, type = "sales_invoice" }: { item?: Id; type?: string } = {}
): Id & { readonly version: number } =>
  call("billing.document.write", {
    type,
    date: TODAY,
    accountId: account,
    lines: [
      {
        description: "Bakım",
        quantity: 10_000,
        unitCode: "C62",
        unitPrice: 1_000_000,
        vatRate: 2_000,
        ...(item === undefined
          ? {}
          : { item: { type: "product.variant", id: item.id } }),
      },
    ],
  });
const variantOf = ({ read }: Books, product: string): Id =>
  read<Id>("SELECT id FROM product_variant WHERE product_id = ?", product)[0]!;
const repeat = ({ save }: Books, account: string): Row =>
  save("schedules.recurring", {
    name: "Aylık bakım",
    kind: "invoice",
    account,
    amount: 1_000,
    frequency: "monthly",
    start: "2026-12-25",
  });

type Case = {
  readonly mapping: Readonly<Record<string, number>>;
  readonly rows: readonly (readonly unknown[])[];
  /** Each way a record of the file is named by another one. */
  readonly uses: Readonly<Record<string, (books: Books, id: string) => void>>;
};

/** Every record a file brings in, and what names one of its rows by the time it is taken back. */
const CASES: Readonly<Record<string, Case>> = {
  "party.account": {
    mapping: { name: 0, kind: 1, opening_balance: 2 },
    rows: [
      ["Kullanılan", "Müşteri", 10],
      ["Boş", "Müşteri", 10],
    ],
    uses: {
      "a draft": (books, id) => invoice(books, id),
      "a proforma": (books, id) => invoice(books, id, { type: "proforma" }),
      "a recurring invoice": (books, id) => repeat(books, id),
      "a reconciliation letter": ({ save }, id) =>
        save("party.letter", { account: id, as_of: TODAY }),
      "a line of its ledger": ({ entry }, id) => entry(id, 100),
      "a cheque": ({ call }, id) =>
        call("cheques.receive", {
          account: id,
          items: [
            {
              kind: "cheque",
              number: "1",
              bank: "Akbank",
              branch: "Bursa",
              drawer: "Ada",
              due_date: "2027-01-15",
              amount: 5_000,
            },
          ],
        }),
      "a sector's record": ({ engine }, id) => {
        const contact = engine.party.accounts.get(id as never)?.contactId;
        engine.registry.contactUses.push(
          () => null,
          (asked) => (asked === contact ? "kefalet" : null)
        );
      },
    },
  },
  "catalog.product": {
    mapping: { name: 0, opening_stock: 1 },
    rows: [
      ["Kullanılan", 5],
      ["Boş", 5],
    ],
    uses: {
      "a draft": (books, id) =>
        invoice(books, books.account("Alan").id, {
          item: variantOf(books, id),
        }),
      "a stock movement": ({ call }, id) =>
        call("catalog.stock.out", {
          product: id,
          quantity: 10_000,
          reason: "Fire",
        }),
    },
  },
  "treasury.account": {
    mapping: { name: 0, kind: 1, opening_balance: 2 },
    rows: [
      ["Kullanılan", "Kasa", 750],
      ["Boş", "Kasa", 750],
    ],
    uses: {
      "a recurring expense": ({ save }, id) =>
        save("schedules.recurring", {
          name: "Kira",
          kind: "expense",
          category: save("treasury.category", { name: "Kira" }).id,
          amount: 30_000,
          frequency: "monthly",
          start: "2027-01-05",
          place: id,
        }),
    },
  },
};
/** Lines, not cards: nothing names one, and taking it back is what "Sil" does. */
const LINES = ["party.movement", "treasury.movement"];

const taken = (books: Books, channel: string) => {
  const { mapping, rows } = CASES[channel] as Case;
  const { batchId, report } = books.call<{
    batchId: number;
    report: { rows: Id[] };
  }>(`${channel}:import-commit`, { fileName: "liste.xlsx", mapping, rows });
  return { batchId, used: report.rows[0]!.id };
};
const left = (books: Books, channel: string): string[] =>
  books
    .list(channel, { limit: 100 })
    .map(({ name }) => String(name))
    .filter((name) => ["Kullanılan", "Boş"].includes(name));

describe("an import taken back", () => {
  it("is tried here for every record a file brings in", () => {
    expect(
      ALL_RECORDS.filter(isImported)
        .map(({ channel }) => channel)
        .sort()
    ).toEqual([...Object.keys(CASES), ...LINES].sort());
  });

  it.each(
    Object.entries(CASES).flatMap(([channel, { uses }]) =>
      Object.keys(uses).map((use) => [channel, use] as const)
    )
  )("leaves a %s that %s names, and takes the other one", (channel, use) => {
    const books = openWorld();
    const { batchId, used } = taken(books, channel);
    CASES[channel]!.uses[use]!(books, used);
    expect(books.answer(`${channel}:import-undo`, batchId)).toMatchObject({
      ok: true,
      done: 1,
      skipped: [{ reason: expect.stringMatching(/\S/u) }],
    });
    expect(left(books, channel)).toEqual(["Kullanılan"]);
  });

  /** What named the first row is itself removed: nothing names the row any more. */
  const removed: Readonly<
    Record<string, readonly [string, (books: Books, id: string) => void]>
  > = {
    "a product's draft": [
      "catalog.product",
      (books, id) => {
        const draft = invoice(books, books.account("Alan").id, {
          item: variantOf(books, id),
        });
        books.call("billing.document:remove", draft);
      },
    ],
    "a cari's draft": [
      "party.account",
      (books, id) => {
        books.call("billing.document:remove", invoice(books, id));
      },
    ],
    "a cari's recurring invoice": [
      "party.account",
      (books, id) => {
        const row = repeat(books, id);
        books.call("schedules.recurring:remove", {
          id: row.id,
          version: row.version,
        });
      },
    ],
    "a cari's letter": [
      "party.account",
      (books, id) => {
        const row = books.save("party.letter", { account: id, as_of: TODAY });
        books.call("party.letter:remove", { id: row.id, version: row.version });
      },
    ],
  };
  it.each(Object.keys(removed))(
    "takes a card back, by Geri al and by Sil, once %s is removed",
    (name) => {
      const [channel, use] = removed[name]!;
      const books = openWorld();
      const { batchId, used } = taken(books, channel);
      use(books, used);
      expect(books.answer(`${channel}:import-undo`, batchId)).toMatchObject({
        done: 2,
        skipped: [],
      });
      const card = books.save(channel, {
        name: "Elle yazılan",
        ...(channel === "party.account" ? { kind: "customer" } : {}),
      });
      use(books, card.id);
      const { id, version } = books.get(channel, card.id);
      books.call(`${channel}:remove`, { id, version });
      expect(books.refused(`${channel}:get`, id)?.code).toBe("NOT_FOUND");
    }
  );

  it("is refused in the words of Sil", () => {
    const books = openWorld();
    const cari = books.account("Ada");
    invoice(books, cari.id);
    expect(
      books.refused("party.account:remove", {
        id: cari.id,
        version: cari.version,
      })?.message
    ).toBe("Cari silinemez: belge içinde geçiyor; pasif yapın.");
    const goods = books.product("Çay");
    invoice(books, cari.id, { item: variantOf(books, goods.id) });
    expect(
      books.refused("catalog.product:remove", {
        id: goods.id,
        version: goods.version,
      })?.message
    ).toBe("Ürün silinemez: belge içinde geçiyor. Etkin işaretini kaldırın.");
  });
});

it("keeps one of a person's accounts a paper names, and removes the one nothing names", () => {
  const books = openWorld();
  const { call, engine, get, refused } = books;
  const lira = books.account("Ada");
  const { contactId } = engine.party.accounts.get(lira.id as never)!;
  const dollar = engine.party.accounts.save({ contactId, currency: "USD" }).id;
  // What names the person holds the last account only.
  engine.registry.contactUses.push(() => "kefalet");
  invoice(books, lira.id);
  const drop = (id: string) => {
    const { version } = get("party.account", id);
    return { id, version };
  };
  expect(refused("party.account:remove", drop(lira.id))?.message).toBe(
    "Cari silinemez: belge içinde geçiyor; pasif yapın."
  );
  call("party.account:remove", drop(dollar));
  expect(books.list("party.account")).toHaveLength(1);
});

it("finds what names a record by an index, however many papers there are", () => {
  const books = openWorld();
  const { db } = books.engine.data;
  const cards = [
    ["party.account", books.account("Ada")],
    ["catalog.product", books.product("Çay")],
  ] as const;
  const asked = new Set<string>();
  const { prepare } = db;
  const watch = vi.spyOn(db, "prepare").mockImplementation((sql) => {
    if (sql.startsWith("SELECT 1 FROM")) asked.add(sql);
    return prepare.call(db, sql);
  });
  for (const [channel, { id, version }] of cards)
    books.call(`${channel}:remove`, { id, version });
  watch.mockRestore();
  expect(
    [...asked].filter((sql) =>
      /document|recurring_task|reconciliation_letter/u.test(sql)
    )
  ).toHaveLength(4);
  const scanned = [...asked].flatMap((sql) =>
    (
      db
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all(...Array.from(sql.matchAll(/\?/gu), () => "x")) as {
        detail: string;
      }[]
    ).flatMap(({ detail }) => (detail.startsWith("SCAN") ? [detail] : []))
  );
  expect(scanned).toEqual([]);
});

it("opens what an older version left without its cari, by the name it had", () => {
  const books = openWorld();
  const { call, engine, get, list } = books;
  const ada = books.account("Ada");
  const draft = invoice(books, ada.id);
  const letter = books.save("party.letter", { account: ada.id, as_of: TODAY });
  const row = repeat(books, ada.id);
  const { contactId } = engine.party.accounts.get(ada.id as never)!;
  for (const [table, id] of [
    ["party_account", ada.id],
    ["party_contact", contactId],
  ] as const)
    engine.data.db
      .prepare(
        `UPDATE ${table} SET deleted_at = '2026-12-22T09:00:00.000Z' WHERE id = ?`
      )
      .run(id);
  expect(list("party.account")).toEqual([]);
  expect(call("billing.document.view", { id: draft.id })).toMatchObject({
    document: { party: { name: "Ada" } },
  });
  expect(list("billing.document")).toMatchObject([{ party_name: "Ada" }]);
  expect(get("party.letter", letter.id)).toMatchObject({ account_name: "Ada" });
  expect(get("schedules.recurring", row.id)).toMatchObject({
    name: "Aylık bakım",
  });
  // A recurring invoice whose cari is gone says so and waits.
  books.later(5);
  expect(call("schedules.recurring.run", { id: row.id })).toMatchObject({
    written: 0,
    refused: [{ message: "Cari bulunamadı." }],
  });
  expect(books.answer("billing.invoice.issue", draft)).toMatchObject({
    ok: false,
    message: "Cari hesap bulunamadı; silinmiş olabilir.",
  });
});
