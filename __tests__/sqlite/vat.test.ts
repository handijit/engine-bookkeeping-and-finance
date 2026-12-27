import { BOOKKEEPING_MIGRATION_CHAIN } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { migrateModules } from "@handijitcom/engine-kit/sqlite";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { openBooks } from "../support/books";

const ONE = 10_000;
const TODAY = "2026-12-22";
type Goods = {
  readonly variant: string;
  readonly itemType: string;
  readonly vatRate: number;
  readonly purchaseVatRate: number;
};
type View = {
  readonly vat: { company: number; cards: Record<string, number> } | null;
  readonly document: {
    readonly version: number;
    readonly vatCorrections: readonly object[];
    readonly lines: readonly { readonly vatRate: number }[];
    readonly totals: { readonly vatTotal: number; readonly payable: number };
  };
};

const open = () => {
  const books = openBooks();
  const { call } = books;
  const goods = (search: string): Goods =>
    (call<Goods[]>("billing.goods.find", { search }) as [Goods])[0];
  const write = (type: string, account: string, input: object) =>
    call<{ id: string; version: number }>("billing.document.write", {
      type,
      date: TODAY,
      accountId: account,
      ...input,
    });
  const view = (id: string) => call<View>("billing.document.view", { id });
  const setRate = (value: number): void => {
    call("core.settings.save", { key: "company.vat_rate", value });
  };
  return { ...books, goods, write, view, setRate };
};
const lineOf = ({ itemType, variant }: Goods) => ({
  item: { type: itemType, id: variant },
  quantity: 10 * ONE,
  unitPrice: 1_000_000,
});

describe("the VAT rate asked of nobody", () => {
  it("is the card's own, else the company's when the line is written", () => {
    const books = open();
    books.product("Defter", { sale_price: 1_000_000 });
    books.product("Kitap", { sale_price: 1_000_000, vat_rate: 1_000 });
    books.product("Muaf", { sale_price: 1_000_000, vat_rate: 0 });
    const rates = () =>
      ["Defter", "Kitap", "Muaf"].map((name) => books.goods(name).vatRate);
    expect(rates()).toEqual([2_000, 1_000, 0]);
    const ada = books.account("Ada").id;
    const { id } = books.write("sales_invoice", ada, {
      lines: ["Defter", "Kitap"].map((name) => lineOf(books.goods(name))),
    });
    books.setRate(500);
    // 0 % is a rate, not an empty one; what is written keeps the rate it was written with.
    expect(rates()).toEqual([500, 1_000, 0]);
    expect(
      books.call("billing.document.start", { type: "sales_invoice" })
    ).toMatchObject({ vatRate: 500 });
    const { document, vat } = books.view(id);
    expect(document.lines.map(({ vatRate }) => vatRate)).toEqual([
      2_000, 1_000,
    ]);
    expect(vat).toEqual({
      company: 500,
      cards: {
        [books.goods("Defter").variant]: 500,
        [books.goods("Kitap").variant]: 1_000,
      },
    });
    const { rows } = books.call<{ rows: { values: object }[] }>(
      "dashboard.report.page",
      { id: "catalog.prices", request: {} }
    );
    expect(rows).toMatchObject([
      { values: { vat_rate: 500 } },
      { values: { vat_rate: 1_000 } },
      { values: { vat_rate: 0 } },
    ]);
  });

  it("is the company's on the day a repeating invoice is written", () => {
    const books = open();
    const { id: account } = books.account("Ada");
    books.setRate(1_000);
    books.save("schedules.recurring", {
      name: "Danışmanlık",
      kind: "invoice",
      account,
      amount: 100_000,
      frequency: "monthly",
      start: TODAY,
    });
    books.call("schedules.recurring.run", {});
    const [draft] = books.list("billing.document");
    expect(books.view(draft?.id as string).document.lines).toMatchObject([
      { vatRate: 1_000 },
    ]);
  });
});

describe("the VAT a supplier wrote", () => {
  it("is kept beside the one worked out, and the goods' cost and the debt follow it", () => {
    const books = open();
    const { id: product } = books.product("Defter", { purchase_price: 1 });
    const supplier = books.account("Ova", { kind: "supplier" });
    const goods = books.goods("Defter");
    const correction = { rate: 2_000, difference: 3, base: 100_000 };
    const draft = books.write("purchase_invoice", supplier.id, {
      externalRef: "OVA-1",
      lines: [{ ...lineOf(goods), vatRate: goods.purchaseVatRate }],
      vatCorrections: [correction],
    });
    expect(books.view(draft.id)).toMatchObject({
      vat: { cards: { [goods.variant]: 2_000 } },
      document: { vatCorrections: [correction] },
    });
    books.call("billing.invoice.issue", draft);
    const { document, vat } = books.view(draft.id);
    expect(vat).toBeNull();
    expect(document.totals).toMatchObject({
      vatTotal: 20_003,
      payable: 120_003,
    });
    expect(books.state(supplier)).toMatchObject({ balance: -120_003 });
    // 100,00 each: the VAT is no part of what they cost.
    expect(books.call("catalog.stock.view", { product })).toMatchObject({
      averageCost: 1_000_000,
      stock: { onHand: 10 * ONE },
    });
  });
});

describe("a file from before the company's rate", () => {
  it("empties the cards that say what the company says, and no other", () => {
    const db = new DatabaseSync(":memory:");
    migrateModules(db, BOOKKEEPING_MIGRATION_CHAIN);
    const unit = db.prepare("SELECT id FROM product_unit LIMIT 1").get()?.[
      "id"
    ];
    const add = db.prepare(
      `INSERT INTO product_product (id, version, created_at, updated_at, code, code_key, name,
          name_sort, search, kind, base_unit_id, vat_rate, exemption_code)
        VALUES (?, 1, '', '', ?, ?, ?, ?, ?, 'stock', ?, ?, ?)`
    );
    for (const [at, [rate, code]] of (
      [
        [2_000, null],
        [1_000, null],
        [0, "351"],
      ] as const
    ).entries()) {
      const name = `K${String(at)}`;
      add.run(
        `01890000-0000-7000-8000-00000000000${String(at)}`,
        ...Array.from({ length: 5 }, () => name),
        unit as string,
        rate,
        code
      );
    }
    // As the first step left it: the indexes of the third are not there yet.
    db.exec(`UPDATE bookkeeping_schema SET version = 1;
      DROP INDEX bookkeeping_document_payable_idx;
      DROP INDEX bookkeeping_document_number_idx`);
    migrateModules(db, BOOKKEEPING_MIGRATION_CHAIN);
    expect(
      db
        .prepare("SELECT vat_rate FROM product_product ORDER BY code")
        .all()
        .map((row) => row["vat_rate"])
    ).toEqual([null, 1_000, 0]);
  });
});
