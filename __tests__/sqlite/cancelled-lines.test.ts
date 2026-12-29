import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { describe, expect, test } from "vitest";

import { openBooks } from "../support/books";

// A line taken back on a later day stands on the statement with the one that takes it back. The two
// never read the same: on the screen, on paper and in Excel the later one says what it is.

const [TODAY, NEXT] = ["2026-12-22", "2026-12-23"] as const;

type Id = { readonly id: string };
type Row = {
  readonly date: string;
  readonly document: string;
  readonly documentId: string;
  readonly label: string;
  readonly type: string;
};
type Books = ReturnType<typeof openBooks>;

/** Writes something on the account and answers what takes it back. */
type Written = (books: Books, account: Id) => () => unknown;

const document =
  (type: string, more: object = {}): Written =>
  ({ call }, account) => {
    const draft = call<object>("billing.document.write", {
      type,
      date: TODAY,
      dueDate: TODAY,
      accountId: account.id,
      lines: [
        {
          description: "Bakım",
          quantity: 10_000,
          unitCode: "C62",
          unitPrice: 1_000_000,
          vatRate: 2_000,
        },
      ],
      ...more,
    });
    const { id } = call<Id>("billing.invoice.issue", draft);
    return () => call("billing.document.cancel", { id, reason: "Yanlış cari" });
  };

const paper =
  (kind: string): Written =>
  ({ call }, account) => {
    const { ids } = call<{ ids: string[] }>("cheques.receive", {
      account: account.id,
      items: [
        {
          kind,
          number: "A-100",
          bank: "Akbank",
          branch: "Bursa",
          drawer: "Ada Ltd.",
          due_date: "2027-01-15",
          amount: 5_000_000,
        },
      ],
    });
    return () => call("cheques.takeBack", { id: ids[0] });
  };

const money =
  (way: "collect" | "pay"): Written =>
  ({ call, save }, account) => {
    const { id: place } = save("treasury.account", {
      name: "Kasa",
      kind: "cash",
      opening_balance: 10_000,
    });
    const { id } = call<Id>(`billing.${way}`, {
      account: account.id,
      amount: 5_000,
      method: "cash",
      place,
      date: TODAY,
      accept: ["over_debt"],
    });
    return () => call("treasury.movement.takeBack", { id });
  };

const entry =
  (description: string): Written =>
  (books, account) => {
    const id = books.entry(account as never, 10_000, { description });
    const { version } = books.get("party.movement", id);
    return () => books.call("party.movement:remove", { id, version });
  };

const devir: Written = ({ get, save }, { id }) => {
  save("party.account", { opening_balance: 10_000 }, get("party.account", id));
  return () =>
    save("party.account", { opening_balance: 0 }, get("party.account", id));
};

const rowsOf = ({ call }: Books, { id }: Id, range: object = {}): Row[] =>
  call<{ rows: Row[] }>("party.account.statement", { account: id, ...range })
    .rows;

/** What the page of a line's record reads. */
const VIEWS: ReadonlyMap<string, string> = new Map([
  ["commercialdocument.document", "billing.document.view"],
  ["treasury.cheque", "cheques.view"],
  ["treasury.movement", "treasury.movement.view"],
]);

const NUMBER = String.raw`[A-Z]+[-\d]+`;

describe("a line taken back on a later day says so", () => {
  test.each<[string, Written, string, string]>([
    [
      "an invoice",
      document("sales_invoice"),
      `Satış faturası ${NUMBER}`,
      `Satış faturası iptali ${NUMBER}`,
    ],
    [
      "a return",
      document("sales_return"),
      `Satış iade faturası ${NUMBER}`,
      `Satış iade faturası iptali ${NUMBER}`,
    ],
    ["a cheque", paper("cheque"), "Çek A-100", "Çek iptali A-100"],
    ["a note", paper("promissory_note"), "Senet A-100", "Senet iptali A-100"],
    [
      "a collection",
      money("collect"),
      `Tahsilat ${NUMBER}`,
      `Tahsilat iptali ${NUMBER}`,
    ],
    ["a payment", money("pay"), `Ödeme ${NUMBER}`, `Ödeme iptali ${NUMBER}`],
    ["a line by hand", entry("Tüp"), "Tüp", String.raw`Tüp \(iptal\)`],
    ["a line without words", entry(""), "Borç", "Borç iptali"],
    ["an earlier debt", devir, "Devir", "Devir iptali"],
  ])("%s", (_, write, first, later) => {
    const books = openBooks();
    const account = books.account("Ada");
    const takeBack = write(books, account);
    const before = rowsOf(books, account);
    books.later(1);
    takeBack();
    const rows = rowsOf(books, account);
    expect(rows.map(({ date }) => date)).toEqual([TODAY, NEXT]);
    expect(rows[0]?.label).toMatch(new RegExp(`^${first}$`, "u"));
    expect(rows[1]?.label).toMatch(new RegExp(`^${later}$`, "u"));
    // Both open the same record while there is one to open, and the day before reads as it did.
    for (const { document: source, documentId } of rows) {
      expect(source).toBe(rows[0]?.document);
      expect(source).not.toBe("bookkeeping.entry");
      const view = VIEWS.get(source);
      if (view !== undefined)
        expect(books.refused(view, { id: documentId }), source).toBeNull();
    }
    expect(
      rowsOf(books, account, { to: TODAY }).map(({ label }) => label)
    ).toEqual(before.map(({ label }) => label));
    const output = { output: "account-statement", record: account.id };
    // On paper and in Excel the type is a column of its own.
    const said = rows[1]?.type as string;
    expect(said).toBe(`${rows[0]?.type as string} iptali`);
    expect(
      books.call<{ html: string }>("outputs.render", output).html
    ).toContain(`<td>${said}</td>`);
    expect(JSON.stringify(books.call("outputs.excel", output))).toContain(
      `"${said}"`
    );
  });

  test.each<[string, string | null, string[]]>([
    ["it gave no name", null, ["Borç", "Borç iptali"]],
    [
      "whose name leaves its number out",
      "Mobilya",
      ["Mobilya", "Mobilya (iptal)"],
    ],
  ])("a sector's own line %s", (_, name, labels) => {
    const inside: { world?: BookkeepingWorld } = {};
    const books = openBooks({
      sector: {
        operations: (world) => {
          inside.world = world;
          if (name !== null)
            world.registry.statementSources.set(
              "dukkan.sale",
              (documentId) => ({
                document: "dukkan.sale",
                documentId,
                number: "S-7",
                label: name,
              })
            );
          return {};
        },
      },
    });
    const account = books.account("Ada");
    const { ledger } = (inside.world as BookkeepingWorld).party;
    const { id } = ledger.post({
      accountId: account.id as never,
      date: TODAY,
      kind: "charge",
      side: "debit",
      amount: 10_000 as never,
      sourceType: "dukkan.sale",
      sourceId: account.id,
    });
    ledger.reverse(id, { date: NEXT });
    expect(rowsOf(books, account).map(({ label }) => label)).toEqual(labels);
  });
});
