// A company that worked on the sample before it took it away: what it did stays, whole.
import { createHash } from "node:crypto";

import { moduleTables } from "@handijitcom/engine-kit/sqlite";
import { auditSampleRemoval } from "@handijitcom/engine-kit/testing";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { BOOKKEEPING_MIGRATION_CHAIN } from "../../lib/sqlite/chain";
import { openBooks } from "../support/books";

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
  const [world] = worlds;
  if (world === undefined) throw new Error("the books did not open");
  const till = String(
    books.list("treasury.account").find(({ kind }) => kind === "cash")?.id
  );
  const invoice = () => {
    const [found] = books.list("billing.document", {
      filters: { state: ["open"], type: ["sales_invoice"] },
    });
    if (found === undefined) throw new Error("the sample has no open invoice");
    return found;
  };
  const sell = (account: string): string => {
    const [goods] = books.call<{ itemType: string; variant: string }[]>(
      "billing.goods.find",
      { search: "bulgur" }
    );
    const draft = books.call<{ id: string; version: number }>(
      "billing.document.write",
      {
        type: "sales_invoice",
        date: "2026-12-22",
        accountId: account,
        lines: [
          {
            item: { type: goods?.itemType, id: goods?.variant },
            quantity: 10_000,
          },
        ],
      }
    );
    books.call("billing.invoice.issue", draft);
    return draft.id;
  };
  /** Puts a file on a record, as its "Dosyalar" tab does. */
  const attach = (type: string, id: string): void => {
    const hash = createHash("sha256").update(id).digest("hex");
    world.attachments.putFile({
      hash,
      storedName: `${hash}.pdf`,
      size: 8,
      mime: "application/pdf",
      extension: "pdf",
      kind: "pdf",
      width: null,
      height: null,
      thumbnail: null,
    });
    world.attachments.createDocument({
      entity: { type, id },
      title: "Sözleşme",
      file: { hash, fileName: "sozlesme.pdf" },
    });
  };
  const filesOf = (type: string, id: string): number =>
    world.attachments.listDocuments({ entity: { type, id } }).length;
  return { ...books, data: world.data, till, invoice, sell, attach, filesOf };
};
type Sample = ReturnType<typeof openSample>;

const collect = (
  { call, till }: Sample,
  account: unknown,
  document?: string
): void =>
  void call("billing.collect", {
    account,
    amount: 5_000,
    method: "cash",
    place: till,
    ...(document === undefined ? {} : { document }),
  });

/** A sample cheque by its number. */
const cheque = ({ list }: Sample, number: string): string =>
  String(list("cheques.cheque", { search: number })[0]?.id);
const bankOf = ({ list }: Sample): string =>
  String(
    list("treasury.account").find(
      ({ currency, kind }) => kind === "bank" && currency === "TRY"
    )?.id
  );

const WORK: Readonly<Record<string, (books: Sample) => void>> = {
  "nothing at all": () => undefined,
  "a sample invoice paid in part": (books) => {
    const { account, id } = books.invoice();
    collect(books, account, id);
  },
  "a sample invoice taken back": (books) => {
    const back = books.call<{ id: string }>("billing.invoice.return", {
      id: books.invoice().id,
    });
    books.call("billing.invoice.issue", { id: back.id, version: 1 });
  },
  "a sample's goods sold to the company's own cari": (books) => {
    const { id } = books.account("Kendi Müşterim");
    collect(books, id, books.sell(id));
  },
  "an invoice of its own to a sample cari": (books) => {
    books.sell(String(books.invoice()["account"]));
  },
  "money between the sample's till and its bank": (books) => {
    books.call("treasury.transfer", {
      from: books.till,
      to: bankOf(books),
      amount: 1_000,
    });
  },
  "a sample cheque endorsed to the company's own cari": (books) => {
    const own = books.account("Kendi Tedarikçim", { kind: "supplier" });
    books.call("cheques.move", {
      ids: [cheque(books, "4471833")],
      to: "endorsed",
      account: own.id,
    });
  },
  "a sample cheque's money taken in the company's own bank": (books) => {
    const own = books.save("treasury.account", {
      name: "Kendi Bankam",
      kind: "bank",
    });
    books.call("cheques.move", {
      ids: [cheque(books, "4471833")],
      to: "collected",
      place: own.id,
    });
  },
  "a sample cheque at the bank collected": (books) => {
    books.call("cheques.move", {
      ids: [cheque(books, "7720145")],
      to: "collected",
      place: bankOf(books),
    });
  },
  "a sample cheque at the bank dishonoured": (books) => {
    books.call("cheques.move", {
      ids: [cheque(books, "7720145")],
      to: "bounced",
      bank_note: "Karşılığı yoktur",
      bank_liability: 0,
      fee: 5_000,
    });
  },
  "a sample cheque endorsed, then dishonoured": (books) => {
    const own = books.account("Kendi Tedarikçim", { kind: "supplier" });
    const ids = [cheque(books, "4471833")];
    books.call("cheques.move", { ids, to: "endorsed", account: own.id });
    books.call("cheques.move", {
      ids,
      to: "bounced",
      bank_note: "Karşılığı yoktur",
      bank_liability: 0,
    });
  },
  "a sample supplier paid with a cheque of the company's own": (books) => {
    const [supplier] = books.list("party.account", { search: "ova un" });
    books.call("cheques.issue", {
      account: supplier?.id,
      items: [
        {
          kind: "cheque",
          number: "K-900",
          bank: "Akbank",
          branch: "Bursa",
          due_date: "2027-02-15",
          amount: 40_000,
        },
      ],
    });
  },
  "files put on a sample cari, line of money and cheque": (books) => {
    const [line] = books.list("treasury.movement");
    books.attach("party.account", String(books.invoice()["account"]));
    books.attach("treasury.movement", String(line?.id));
    books.attach("treasury.cheque", cheque(books, "4471833"));
  },
  "a sample note paid from the sample's bank": (books) => {
    books.call("cheques.move", {
      ids: [cheque(books, "V-03")],
      to: "paid",
      place: bankOf(books),
    });
  },
};

it.each(Object.entries(WORK))("the sample goes whole after: %s", (_, work) => {
  const books = openSample();
  work(books);
  expect(
    auditSampleRemoval({
      data: books.data,
      registry: moduleTables(BOOKKEEPING_MIGRATION_CHAIN),
      clear: () => books.call("sample.clear"),
    })
  ).toEqual([]);
  // What is left is still read, its cheques too.
  books.call("dashboard.today");
  for (const { id } of books.list("cheques.cheque"))
    books.call("cheques.view", { id });
  for (const { id } of books.list("billing.document"))
    books.call("billing.document.view", { id });
});

/** What a search of the file finds: the whole program's, the lists' own and an invoice line's. */
const found = ({ call, list }: Sample, search: string): string[] => [
  ...call<{ title: string }[]>("shell.search", { text: search }).map(
    ({ title }) => `arama: ${title}`
  ),
  ...[
    "party.account",
    "catalog.product",
    "billing.document",
    "cheques.cheque",
    "schedules.due",
    "treasury.movement",
  ].flatMap((channel) =>
    list(channel, { search }).map(({ id }) => `${channel}: ${id}`)
  ),
  ...call<{ variant: string }[]>("billing.goods.find", { search }).map(
    ({ variant }) => `mal: ${variant}`
  ),
];

it("a sample cari the company sold to stays with its file", () => {
  const books = openSample();
  const cari = String(books.invoice()["account"]);
  books.attach("party.account", cari);
  books.sell(cari);
  books.call("sample.clear");
  expect(books.list("party.account").map(({ id }) => id)).toEqual([cari]);
  expect(books.filesOf("party.account", cari)).toBe(1);
});

/** How many records each full-text index of the file holds words of. */
const indexed = ({ read }: Sample): Record<string, number> =>
  Object.fromEntries(
    read<{ name: string }>(
      "SELECT name FROM pragma_table_list WHERE type = 'virtual' ORDER BY name"
    ).map(({ name }) => [
      name,
      read<{ rows: number }>(`SELECT COUNT(*) AS rows FROM "${name}"`)[0]
        ?.rows ?? 0,
    ])
  );

it("nothing of the sample is found once it is gone, not by a record written later either", () => {
  const books = openSample();
  const said = new Set<string>();
  const add = (value: unknown): void => {
    if (typeof value === "string" && value.trim().length > 2) said.add(value);
  };
  for (const row of books.list("party.account", { limit: 100 }))
    for (const key of ["name", "phone", "tax_number"]) add(row[key]);
  for (const row of books.list("catalog.product", { limit: 100 }))
    for (const key of ["name", "code", "barcode"]) add(row[key]);
  for (const row of books.list("billing.document", { limit: 100 }))
    for (const key of ["number", "external_ref", "party_name"]) add(row[key]);
  for (const row of books.list("cheques.cheque", { limit: 100 }))
    add(row["number"]);
  const words = [...said];
  expect(words.length).toBeGreaterThan(40);
  // Each is found while the sample is there: the search below asks the right words.
  expect(words.filter((word) => found(books, word).length === 0)).toEqual([]);

  expect(indexed(books)["product_product_fts"]).toBeGreaterThan(0);
  books.call("sample.clear");
  expect(indexed(books)).toEqual({
    attachment_file_fts: 0,
    commercialdocument_document_fts: 0,
    product_product_fts: 0,
  });
  const left = (): string[] =>
    words.flatMap((word) =>
      found(books, word).map((hit) => `${word} → ${hit}`)
    );
  expect(left()).toEqual([]);
  // The company's first records take the places the sample's had in the indexes.
  const own = books.account("Zz Kendi");
  for (let index = 0; index < 12; index += 1)
    books.save("catalog.product", { name: `Zz mal ${String(index)}` });
  books.call("billing.document.write", {
    type: "sales_invoice",
    date: "2026-12-22",
    accountId: own.id,
    lines: [
      {
        description: "Zz iş",
        quantity: 10_000,
        unitCode: "C62",
        unitPrice: 100_000,
        vatRate: 2_000,
      },
    ],
  });
  // A number series begins again: the codes are the new products' own now.
  expect(left().filter((hit) => !/^U\d{6} /u.test(hit))).toEqual([]);
});
