// S01, S02 and S19 of the engine document: a sale to its last lira, taken back, and handed to GİB.
import { expect, test } from "vitest";

import { openBooks } from "../support/books";

type Id = { readonly id: string };
type View = {
  readonly state: string;
  readonly number: string;
  readonly openAmount: number;
  readonly document: {
    readonly version: number;
    readonly lines: readonly {
      readonly id: string;
      readonly description: string;
    }[];
  };
};
type Check = {
  readonly kind: string;
  readonly issues: readonly { readonly field: string; message: string }[];
};

const TODAY = "2026-12-22";

const openShop = () => {
  const books = openBooks();
  const { call } = books;
  const view = (id: string): View => call("billing.document.view", { id });
  const issue = (account: Id, lines: readonly object[]): string => {
    const draft = call<Id>("billing.document.write", {
      type: "sales_invoice",
      date: TODAY,
      dueDate: "2027-01-21",
      accountId: account.id,
      lines,
    });
    call("billing.invoice.issue", draft);
    return draft.id;
  };
  return {
    ...books,
    view,
    issue,
    dues: (): object[] =>
      books.list("schedules.due").map(({ id, open_amount: open }) => ({
        id,
        open,
      })),
    line: (name: string, vatRate = 2_000) => {
      const [goods] = call<
        { variant: string; itemType: string; name: string }[]
      >("billing.goods.find", { search: name });
      return {
        item: { type: goods?.itemType, id: goods?.variant },
        description: name,
        quantity: 20_000,
        unitCode: "C62",
        unitPrice: 1_000_000,
        vatRate,
      };
    },
    onHand: (name: string): number | null | undefined =>
      call<{ onHand: number | null }[]>("billing.goods.find", {
        search: name,
      })[0]?.onHand,
    vat: () =>
      call<{ rows: { values: Record<string, unknown> }[] }>(
        "dashboard.report.page",
        { id: "billing.vat", request: {} }
      ).rows.map(({ values }) => [
        values["type_name"],
        values["vat_rate"],
        values["base"],
        values["vat"],
      ]),
  };
};

test("S01, S02: a sale is collected in two, cancelled whole; another gives one line back", () => {
  const shop = openShop();
  const { call, dues, issue, line, onHand, save, state, view } = shop;
  const ada = shop.account("Ada");
  for (const name of ["Vida", "Boya", "Ekmek"])
    shop.product(name, { opening_stock: 100_000 });
  save("treasury.account", { name: "Merkez kasa", kind: "cash" });
  const bank = save("treasury.account", { name: "Halkbank", kind: "bank" });
  const lines = [line("Vida"), line("Boya"), line("Ekmek", 1_000)];

  const sold = issue(ada, lines);
  // Three lines of 200 lira: two with 20 %, one with 10 %.
  expect(view(sold)).toMatchObject({ state: "open", openAmount: 70_000 });
  expect(onHand("Vida")).toBe(80_000);
  expect(state(ada)["balance"]).toBe(70_000);
  expect(dues()).toHaveLength(1);
  expect(shop.vat()).toEqual(
    expect.arrayContaining([
      ["Satış faturası", 2_000, 40_000, 8_000],
      ["Satış faturası", 1_000, 20_000, 2_000],
    ])
  );
  const collect = (amount: number, more: object = {}) =>
    call("billing.collect", {
      account: ada.id,
      document: sold,
      amount,
      ...more,
    });
  collect(30_000, { method: "card", place: bank.id });
  expect(view(sold)).toMatchObject({ state: "partial", openAmount: 40_000 });
  collect(40_000);
  expect(view(sold)).toMatchObject({ state: "paid", openAmount: 0 });
  expect(dues()).toEqual([]);
  expect(state(ada)["balance"]).toBe(0);

  // The money stays the customer's: it waits as an advance for the next invoice.
  call("billing.document.cancel", { id: sold, reason: "Yanlış müşteri" });
  expect(view(sold).state).toBe("cancelled");
  expect(onHand("Vida")).toBe(100_000);
  expect(state(ada)["balance"]).toBe(-70_000);
  expect(dues()).toEqual([]);

  const veli = shop.account("Veli");
  const second = issue(veli, lines);
  const back = call<Id>("billing.invoice.return", { id: second });
  const draft = view(back.id).document;
  call("billing.document.write", {
    id: back.id,
    version: draft.version,
    type: "sales_return",
    date: TODAY,
    accountId: veli.id,
    lines: draft.lines.filter(({ description }) => description === "Ekmek"),
  });
  call("billing.invoice.issue", {
    id: back.id,
    version: view(back.id).document.version,
  });
  expect(state(veli)["balance"]).toBe(48_000);
  expect(view(second)).toMatchObject({ state: "partial", openAmount: 48_000 });
  expect(["Vida", "Boya", "Ekmek"].map(onHand)).toEqual([
    80_000, 80_000, 100_000,
  ]);
});

test("S19: the series follow the customer; what GİB's file misses is named, then it is written", () => {
  const shop = openShop();
  const { call, issue, refused, save, view } = shop;
  call("core.company.save", {
    name: "Demir Ticaret",
    legal_name: "Demir Ticaret Limited Şirketi",
    tax_office: "Kadıköy",
    tax_number: "1234567890",
    address: "Bağdat Caddesi 1",
    district: "Kadıköy",
    city: "İstanbul",
  });
  const buyer = {
    tax_office: "Osmangazi",
    address: "Atatürk Caddesi 5",
    city: "Bursa",
  };
  const firm = shop.account("Ova Gıda A.Ş.", {
    ...buyer,
    tax_profile: "company",
    tax_number: "1234567890",
    e_invoice: true,
  });
  const person = shop.account("Can Kaya", { ...buyer, district: "Nilüfer" });
  const line = {
    description: "Danışmanlık",
    quantity: 10_000,
    unitCode: "C62",
    unitPrice: 1_000_000,
    vatRate: 2_000,
  };
  const registered = issue(firm, [line]);
  const other = issue(person, [line]);
  expect([view(registered).number, view(other).number]).toEqual([
    expect.stringMatching(/^EFT2026/u),
    expect.stringMatching(/^SFT2026/u),
  ]);
  const check = (id: string): Check =>
    call("billing.invoice.eInvoice.check", { id });
  expect(check(registered)).toMatchObject({ kind: "efatura" });
  expect(check(registered).issues).toEqual([
    expect.objectContaining({ message: expect.stringContaining("ilçe") }),
  ]);
  expect(refused("billing.invoice.eInvoice", { id: registered })).not.toBe(
    null
  );
  save("party.account", { district: "Osmangazi" }, firm);
  expect(check(registered).issues).toEqual([]);
  const file = call<{ xml: string }>("billing.invoice.eInvoice", {
    id: registered,
  });
  expect(file.xml).toContain(view(registered).number);

  const portal = call<{
    issues: object[];
    buyer: { label: string; value: string }[];
  }>("billing.invoice.eArchive.portal", { id: other });
  expect(portal.buyer.map(({ value }) => value).join(" ")).toContain("Nilüfer");
  call("billing.invoice.eDocument", {
    id: other,
    number: "GIB2026000000001",
    uuid: null,
  });
  expect(
    call<{ rows: { label: string }[] }>("party.account.statement", {
      account: person.id,
    }).rows[0]?.label
  ).toContain("GIB2026000000001");
});

test("a document's series is the user's own: its letters start the next number", () => {
  const shop = openShop();
  const { issue, refused, save, view } = shop;
  save("billing.series", {
    name: "Şube",
    prefix: "SUB",
    document_type: "sales_invoice",
    is_default: true,
  });
  const line = {
    description: "Danışmanlık",
    quantity: 10_000,
    unitCode: "C62",
    unitPrice: 1_000_000,
    vatRate: 2_000,
  };
  expect(view(issue(shop.account("Ada"), [line])).number).toMatch(/^SUB2026/u);
  // The letters of another series are taken.
  expect(
    refused("billing.series:save", {
      name: "Yeni",
      prefix: "SUB",
      document_type: "sales_invoice",
    })?.code
  ).toBe("CONFLICT");
});

test("a closed month keeps its figures: a paper's number is still written, a cancellation is dated after it", () => {
  const shop = openShop();
  const { call, issue, state, view } = shop;
  const ada = shop.account("Ada");
  const id = issue(ada, [
    {
      description: "Danışmanlık",
      quantity: 10_000,
      unitCode: "C62",
      unitPrice: 1_000_000,
      vatRate: 2_000,
    },
  ]);
  shop.later(15);
  call("settings.period.lock", { through: "2026-12-31" });
  call("billing.invoice.formNo", { id, number: "A-1" });
  expect(view(id)).toMatchObject({ document: { formNumber: "A-1" } });
  call("billing.document.cancel", { id, reason: "Yanlış müşteri" });
  expect(view(id).state).toBe("cancelled");
  expect(state(ada)["balance"]).toBe(0);
});
