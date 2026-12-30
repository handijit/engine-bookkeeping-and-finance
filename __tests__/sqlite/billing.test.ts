import { DOCUMENT_CHOICE_CHANNELS } from "@handijitcom/doc-template/sqlite";
import { formatMoney } from "@handijitcom/app-kit";
import type { Kurus } from "@handijitcom/decimal";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import { describe, expect, test } from "vitest";

import { openBooks } from "../support/books";

type View = {
  readonly state: string;
  readonly number: string;
  readonly openAmount: number;
  readonly dueDate: string | null;
  readonly nextType: string | null;
  readonly isReturnable: boolean;
  readonly overLimitReason: string | null;
  readonly payments: readonly { id: string; amount: number; number: string }[];
  readonly links: readonly { id: string; label: string; number: string }[];
  readonly document: {
    readonly id: string;
    readonly version: number;
    readonly number: string | null;
    readonly formNumber: string | null;
    readonly lines: readonly { id: string; quantity: number }[];
    readonly totals: { readonly payable: number };
  };
};
type Goods = {
  readonly variant: string;
  readonly name: string;
  readonly unitCode: string;
  readonly itemType: string;
  readonly salePrice: number | null;
  readonly onHand: number | null;
};

const TODAY = "2026-12-22";
const NOWHERE = "01890000-0000-7000-8000-000000000000";

/** Books with the short ways of a document. */
const openBilling = () => {
  const books = openBooks();
  const { call } = books;
  const draft = (type: string, account: { id: string }, input: object = {}) =>
    call<{ id: string; version: number }>("billing.document.write", {
      type,
      date: TODAY,
      accountId: account.id,
      lines: [
        {
          description: "Danışmanlık",
          quantity: 10_000,
          unitCode: "C62",
          unitPrice: 1_000_000,
          vatRate: 2_000,
        },
      ],
      ...input,
    });
  const issue = (
    type: string,
    account: { id: string },
    input: object = {}
  ): string => {
    const written = draft(type, account, input);
    call("billing.invoice.issue", written);
    return written.id;
  };
  return {
    ...books,
    draft,
    issue,
    view: (id: string): View => call("billing.document.view", { id }),
    goods: (search: string): Goods =>
      (call<Goods[]>("billing.goods.find", { search }) as [Goods])[0],
    tab: (...state: string[]) =>
      books
        .list("billing.document", { filters: { state } })
        .map(({ id }) => id),
  };
};

const goodsLine = (goods: Goods, quantity: number) => ({
  item: { type: goods.itemType, id: goods.variant },
  description: goods.name,
  quantity,
  unitCode: goods.unitCode,
  unitPrice: goods.salePrice ?? 0,
  vatRate: 2_000,
});

describe("billing: a sale from its draft to its money", () => {
  test("a draft is written, corrected, issued, owed, paid in part and then whole", () => {
    const books = openBilling();
    const { call, draft, tab, view } = books;
    const ada = books.account("Ada", { due_rule: "days", due_value: 30 });
    expect(
      call("billing.document.start", { type: "sales_invoice", account: ada.id })
    ).toEqual({
      date: TODAY,
      dueDate: "2027-01-21",
      currency: "TRY",
      pricesIncludeVat: false,
      vatRate: 2_000,
    });
    expect(call("billing.document.start", { type: "proforma" })).toMatchObject({
      dueDate: null,
      currency: "TRY",
    });
    const written = draft("sales_invoice", ada, { dueDate: "2027-01-21" });
    expect(tab("draft")).toEqual([written.id]);
    expect(view(written.id)).toMatchObject({
      state: "draft",
      number: "Taslak",
      openAmount: 0,
      isReturnable: false,
      payments: [],
    });
    const saved = call<{ id: string; version: number }>(
      "billing.document.write",
      {
        ...written,
        type: "sales_invoice",
        date: TODAY,
        accountId: ada.id,
        dueDate: "2027-01-21",
        note: "Aralık",
        lines: [
          {
            description: "Danışmanlık",
            quantity: 20_000,
            unitPrice: 1_000_000,
            unitCode: "C62",
            vatRate: 2_000,
          },
        ],
      }
    );
    call("billing.invoice.issue", saved);
    expect(view(written.id)).toMatchObject({
      state: "open",
      openAmount: 24_000,
      dueDate: "2027-01-21",
      isReturnable: true,
    });
    expect(books.state(ada)["balance"]).toBe(24_000);
    // Paid in part from the invoice itself, then the rest from the cari.
    call("billing.collect", {
      account: ada.id,
      amount: 10_000,
      document: written.id,
    });
    expect(view(written.id)).toMatchObject({
      state: "partial",
      openAmount: 14_000,
    });
    expect(tab("open", "partial", "overdue")).toEqual([written.id]);
    const rest = call<{ id: string; number: string }>("billing.collect", {
      account: ada.id,
      amount: 14_000,
      method: "wire_transfer",
    });
    const paid = view(written.id);
    expect(paid.state).toBe("paid");
    expect(paid.payments.map(({ amount }) => amount)).toEqual([10_000, 14_000]);
    expect(paid.payments[1]?.number).toBe(rest.number);
    expect(tab("paid")).toEqual([written.id]);
    // Taken back: what it closed is owed again.
    call("treasury.movement.takeBack", { id: rest.id });
    expect(view(written.id)).toMatchObject({
      state: "partial",
      openAmount: 14_000,
    });
    const rows = call<{ rows: { label: string }[] }>(
      "party.account.statement",
      {
        account: ada.id,
      }
    ).rows.map(({ label }) => label);
    expect(rows[0]).toBe(`Satış faturası ${paid.number}`);
    expect(rows[1]).toMatch(/^Tahsilat /u);
  });

  test("goods leave the stock with the invoice and come back with its cancellation", () => {
    const books = openBilling();
    const { call, goods, issue, view } = books;
    const ada = books.account("Ada");
    books.product("Vida", {
      unit: "kutu",
      sale_price: 500_000,
      opening_stock: 100_000,
    });
    const vida = goods("vida");
    expect(vida).toMatchObject({
      name: "Vida (kutu)",
      unitCode: "C62",
      salePrice: 500_000,
      onHand: 100_000,
    });
    const id = issue("sales_invoice", ada, {
      lines: [goodsLine(vida, 30_000)],
    });
    expect(goods("vida").onHand).toBe(70_000);
    // The reason is asked for, never demanded.
    call("billing.document.cancel", { id });
    expect(goods("vida").onHand).toBe(100_000);
    expect(view(id).state).toBe("cancelled");
    expect(books.tab("cancelled")).toEqual([id]);
    expect(books.state(ada)["balance"]).toBe(0);
  });

  test("over the risk limit it asks why and keeps the answer", () => {
    const books = openBilling();
    const ada = books.account("Ada", { credit_limit: 10_000 });
    const written = books.draft("sales_invoice", ada);
    expect(books.refused("billing.invoice.issue", written)).toMatchObject({
      code: "INVALID",
      fields: [{ field: "reason" }],
    });
    books.call("billing.invoice.issue", { ...written, reason: "Patron bilir" });
    expect(books.view(written.id).overLimitReason).toBe("Patron bilir");
  });

  test("a debt whose day passed is overdue; the oldest is closed first", () => {
    const books = openBilling();
    const ada = books.account("Ada");
    const [first, second] = [
      books.issue("sales_invoice", ada, { dueDate: TODAY }),
      books.issue("sales_invoice", ada, { dueDate: "2027-01-30" }),
    ];
    books.later(3);
    expect(books.tab("overdue")).toEqual([first]);
    expect(
      books.call("billing.allocate.preview", {
        account: ada.id,
        amount: 15_000,
      })
    ).toMatchObject({
      left: 0,
      targets: [
        {
          amount: 12_000,
          label: expect.stringMatching(/^Satış faturası SFT/u),
        },
        { amount: 3_000 },
      ],
    });
    // Paid for the second one: it is closed though the first is older.
    books.call("billing.collect", {
      account: ada.id,
      amount: 12_000,
      document: second,
    });
    expect(books.view(second as string).state).toBe("paid");
    expect(books.view(first as string).state).toBe("overdue");
  });
});

describe("billing: purchases, dispatches and returns", () => {
  test("a purchase asks the seller's number, once, and is paid from the bank", () => {
    const books = openBilling();
    const { call, draft, refused, view } = books;
    const demir = books.account("Demir", { kind: "supplier" });
    const written = draft("purchase_invoice", demir);
    expect(refused("billing.invoice.issue", written)?.fields?.[0]?.field).toBe(
      "externalRef"
    );
    call("billing.invoice.issue", {
      ...draft("purchase_invoice", demir, { externalRef: "DMR-1" }),
    });
    expect(
      refused("billing.document.write", {
        type: "purchase_invoice",
        date: TODAY,
        accountId: demir.id,
        externalRef: "DMR-1",
        lines: [],
      })
    ).toMatchObject({ code: "CONFLICT", fields: [{ field: "externalRef" }] });
    const [bill] = books.tab("open") as [string];
    expect(view(bill).number).toBe("DMR-1");
    call("billing.pay", {
      account: demir.id,
      amount: 12_000,
      method: "wire_transfer",
      document: bill,
    });
    expect(view(bill).state).toBe("paid");
    expect(books.state(demir)["balance"]).toBe(0);
  });

  test("dispatches wait for their invoice, together, and warn before the seventh day", () => {
    const books = openBilling();
    const { call, goods, issue, view } = books;
    const ada = books.account("Ada");
    books.product("Boya", { sale_price: 1_000_000, opening_stock: 100_000 });
    const lines = [goodsLine(goods("boya"), 20_000)];
    const ids = [
      issue("sales_dispatch", ada, { lines }),
      issue("sales_dispatch", ada, { lines }),
    ];
    expect(goods("boya").onHand).toBe(60_000);
    expect(view(ids[0] as string)).toMatchObject({
      state: "issued",
      nextType: "sales_invoice",
    });
    expect(call("billing.unbilled.scan")).toEqual({ opened: 0, closed: 0 });
    books.later(5);
    expect(call("billing.unbilled.scan")).toEqual({ opened: 2, closed: 0 });
    expect(call("billing.unbilled.scan")).toEqual({ opened: 0, closed: 0 });
    const { id } = call<{ id: string }>("billing.document.convert", { ids });
    const invoice = view(id);
    expect(invoice.document.lines).toHaveLength(2);
    call("billing.invoice.issue", { id, version: invoice.document.version });
    // The goods left with the dispatches: the invoice takes nothing more.
    expect(goods("boya").onHand).toBe(60_000);
    expect(view(ids[0] as string)).toMatchObject({
      state: "invoiced",
      nextType: null,
    });
    expect(view(id).links.map(({ label }) => label)).toEqual([
      "Satış irsaliyesi",
      "Satış irsaliyesi",
    ]);
    expect(call("billing.unbilled.scan")).toEqual({ opened: 0, closed: 2 });
    expect(
      books.refused("billing.document.convert", { ids: [id] })?.message
    ).toContain("Aynı türden");
  });

  test("a return gives back what is left of the invoice and lowers the debt", () => {
    const books = openBilling();
    const { call, issue, view } = books;
    const ada = books.account("Ada");
    const id = issue("sales_invoice", ada);
    const back = call<{ id: string }>("billing.invoice.return", { id });
    call("billing.invoice.issue", {
      id: back.id,
      version: view(back.id).document.version,
    });
    expect(view(back.id)).toMatchObject({
      state: "issued",
      isReturnable: false,
    });
    expect(view(id)).toMatchObject({ state: "returned", isReturnable: false });
    expect(books.state(ada)["balance"]).toBe(0);
    expect(books.refused("billing.invoice.return", { id: back.id })?.code).toBe(
      "WRONG_STATUS"
    );
  });
});

describe("billing: goods sent back", () => {
  test("a draft that is not there is not issued", () => {
    const books = openBilling();
    expect(
      books.refused("billing.invoice.issue", { id: NOWHERE, version: 1 })?.code
    ).toBe("NOT_FOUND");
  });

  test("a purchase's return closes its own debt before an older one", () => {
    const books = openBilling();
    const veli = books.account("Veli", { kind: "supplier" });
    const older = books.issue("purchase_invoice", veli, { externalRef: "V-1" });
    const bill = books.issue("purchase_invoice", veli, { externalRef: "V-2" });
    const { id } = books.call<{ id: string }>("billing.invoice.return", {
      id: bill,
    });
    books.call("billing.invoice.issue", {
      id,
      version: books.view(id).document.version,
    });
    expect(books.view(bill).openAmount).toBe(0);
    expect(books.view(older).openAmount).toBeGreaterThan(0);
  });
});

describe("billing: the lines' cards, the preview and a document without a cari", () => {
  test("a card brings its withholding; an unknown one is refused", () => {
    const books = openBilling();
    const ada = books.account("Ada");
    books.product("Taşıma", { kind: "service", withholding: "624" });
    books.product("Yeni kart");
    expect(books.goods("yeni").onHand).toBe(0);
    const haulage = books.goods("taşıma");
    expect(haulage).toMatchObject({ withholding: "624", onHand: null });
    const { id } = books.draft("sales_invoice", ada, {
      lines: [
        {
          item: { type: haulage.itemType, id: haulage.variant },
          quantity: 10_000,
        },
      ],
    });
    expect(books.view(id).document.lines[0]).toMatchObject({
      description: "Taşıma",
      withholding: { code: "624" },
    });
    expect(
      books.refused("billing.document.write", {
        type: "sales_invoice",
        date: TODAY,
        accountId: ada.id,
        lines: [
          { item: { type: haulage.itemType, id: NOWHERE }, quantity: 10_000 },
        ],
      })
    ).not.toBeNull();
  });

  test("the preview names what an amount closes, on either side", () => {
    const books = openBilling();
    const ada = books.account("Ada", { opening_balance: 5_000 });
    const veli = books.account("Veli");
    const id = books.issue("sales_invoice", ada);
    const bill = books.issue("purchase_invoice", veli, { externalRef: "V-1" });
    const preview = (account: string, way: string) =>
      books.call("billing.allocate.preview", { account, amount: 20_000, way });
    expect(preview(ada.id, "in")).toEqual({
      left: 3_000,
      targets: [
        { label: "Önceki borç", date: TODAY, amount: 5_000 },
        {
          label: `Satış faturası ${books.view(id).number}`,
          date: TODAY,
          amount: 12_000,
        },
      ],
    });
    expect(preview(veli.id, "out")).toEqual({
      left: 8_000,
      targets: [{ label: "Alış faturası V-1", date: TODAY, amount: 12_000 }],
    });
    expect(books.view(bill).state).toBe("open");
    // The seller's number is asked when it is issued, not before.
    const kept = books.draft("purchase_invoice", veli);
    expect(books.view(kept.id).number).toBe("Taslak");
  });

  test("a proforma is issued without a cari; a draft goes on the form too", () => {
    const books = openBilling();
    const line = {
      description: "Danışmanlık",
      quantity: 10_000,
      unitCode: "C62",
      unitPrice: 1_000_000,
      vatRate: 2_000,
    };
    const written = books.call<{ id: string; version: number }>(
      "billing.document.write",
      { type: "proforma", date: TODAY, lines: [line] }
    );
    const form = books.call<{ title: string }>("outputs.render", {
      output: "invoice",
      record: written.id,
      layout: "form",
    });
    expect(form.title).toBe("Matbu fatura · Taslak");
    books.call("billing.invoice.issue", written);
    expect(books.view(written.id).number).toMatch(/^PRF/u);
    expect(
      books.refused("outputs.render", {
        output: "invoice",
        record: NOWHERE,
        layout: "form",
      })?.code
    ).toBe("NOT_FOUND");
  });
});

describe("billing: the e-document and the records", () => {
  test("GİB's file, the portal's form and the numbers given to it", () => {
    const books = openBilling();
    const { call, issue, view } = books;
    const ada = books.account("Ada");
    const id = issue("sales_invoice", ada);
    expect(call("billing.invoice.eInvoice.check", { id })).toMatchObject({
      kind: "earsiv",
    });
    expect(call("billing.invoice.eArchive.portal", { id })).toBeTruthy();
    expect(books.refused("billing.invoice.eInvoice", { id })).not.toBeNull();
    const without = () =>
      books.list("billing.document", { filters: { "no-e-document": true } });
    expect(without()).toHaveLength(1);
    call("billing.invoice.eDocument", {
      id,
      number: "GIB2026000000001",
      uuid: null,
    });
    expect(without()).toHaveLength(0);
    call("billing.invoice.formNo", { id, number: "A-000123" });
    expect(view(id).document.formNumber).toBe("A-000123");
    // Found by its number, and named by both numbers in the statement.
    const { number } = view(id);
    expect(call("shell.search", { text: number })).toMatchObject([
      { kind: "document", id, title: number },
    ]);
    expect(
      call<{ rows: { label: string }[] }>("party.account.statement", {
        account: ada.id,
      }).rows[0]?.label
    ).toBe(`Satış faturası ${number} (e-belge GIB2026000000001)`);
  });

  test("a draft's own fields are corrected and it is removed; an issued one stays", () => {
    const books = openBilling();
    const ada = books.account("Ada");
    const written = books.draft("sales_invoice", ada);
    const noted = books.save(
      "billing.document",
      { note: "Not", due_date: "2027-01-05", date: TODAY },
      written as never
    );
    expect(noted).toMatchObject({ note: "Not", due_date: "2027-01-05" });
    // What is not sent stays as it is.
    const dated = books.save("billing.document", { date: "2026-12-21" }, noted);
    expect(dated).toMatchObject({
      note: "Not",
      due_date: "2027-01-05",
      date: "2026-12-21",
    });
    const saved = books.save("billing.document", { note: null }, dated);
    expect(saved).toMatchObject({ note: null, date: "2026-12-21" });
    expect(books.refused("billing.document:save", { date: TODAY })?.code).toBe(
      "INVALID"
    );
    books.call("billing.document:remove", {
      id: saved.id,
      version: saved.version,
    });
    expect(books.tab("draft")).toEqual([]);
    const id = books.issue("sales_invoice", ada);
    const row = books.get("billing.document", id);
    expect(
      books.refused("billing.document:remove", { id, version: row.version })
        ?.code
    ).toBe("WRONG_STATUS");
    for (const field of ["number", "payable", "date"])
      expect(
        books.list("billing.document", {
          sort: { field, direction: "asc" },
          search: "ada",
        })
      ).toHaveLength(1);
  });

  test("a foreign cari's money asks its rate; what is not there is refused", () => {
    const books = openBilling();
    const euro = books.account("Euro", { currency: "EUR" });
    const ada = books.account("Ada");
    expect(
      books.refused("billing.collect", { account: euro.id, amount: 100 })
        ?.fields
    ).toMatchObject([{ field: "rate" }]);
    books.call("billing.collect", {
      account: euro.id,
      amount: 100,
      rate: 50_000_000,
      accept: ["over_debt"],
    });
    expect(books.call("billing.places", { currency: "EUR" })).toMatchObject([
      { kind: "cash" },
    ]);
    const id = books.issue("sales_invoice", ada);
    for (const [channel, input] of [
      ["billing.document.view", { id: NOWHERE }],
      ["billing.collect", { account: NOWHERE, amount: 1 }],
      ["billing.document.start", { type: "proforma", account: NOWHERE }],
      [
        "billing.collect",
        { account: euro.id, amount: 1, rate: 1_000_000, document: id },
      ],
    ] as const)
      expect(books.refused(channel, input)?.code).toBe("NOT_FOUND");
  });
});

type Printed = {
  readonly html: string;
  readonly title: string;
  readonly widthMm: number;
};

describe("billing: what is printed", () => {
  test("S20: an invoice tells what is paid for it and what is left, never the cari's older debts", () => {
    const books = openBilling();
    const { call, issue, view } = books;
    const ada = books.account("Ada", { opening_balance: 150_000 });
    const id = issue("sales_invoice", ada, {
      lines: [
        {
          description: "Danışmanlık",
          quantity: 10_000,
          unitCode: "C62",
          unitPrice: 16_666_667,
          vatRate: 2_000,
        },
      ],
    });
    const print = (output: string, record: string, layout?: string): Printed =>
      call("outputs.render", { output, record, layout });
    const { html, title } = print("invoice", id);
    expect(title).toBe(`Satış faturası ${view(id).number} · Ada`);
    const money = (output: string): readonly (string | undefined)[] =>
      ["Ödenen", "Kalan"].map(
        (label) =>
          new RegExp(`<td>${label}</td><td class="num">([^<]*)<`, "u").exec(
            output
          )?.[1]
      );
    expect(html).not.toMatch(/borcunuz|borçlu/u);
    expect(money(html)).toEqual([undefined, "2.000,00 TL"]);
    // The opening is closed first: the invoice still owes the rest.
    call("billing.collect", {
      account: ada.id,
      amount: 180_000,
      method: "wire_transfer",
    });
    expect(view(id)).toMatchObject({ state: "partial", openAmount: 170_000 });
    expect(books.state(ada)["balance"]).toBe(170_000);
    // The same paper printed later says how it stands that day.
    expect(money(print("invoice", id).html)).toEqual([
      "300,00 TL",
      "1.700,00 TL",
    ]);
    call("billing.document.cancel", { id, money: "kept" });
    const cancelled = print("invoice", id, "A5").html;
    expect(cancelled).toMatch(/İPTAL EDİLDİ/u);
    expect(money(cancelled)).toEqual([undefined, undefined]);
  });

  test("the company leaves out what the law does not ask for, and an issued paper keeps its own", () => {
    const books = openBilling();
    const ada = books.account("Ada Market");
    const html = (output: string, record: string): string =>
      books.call<{ html: string }>("outputs.render", { output, record }).html;
    const papers = () =>
      [
        ["proforma", books.issue("proforma", ada)],
        ["invoice", books.issue("sales_invoice", ada)],
        ["despatch", books.issue("sales_dispatch", ada)],
        [
          "receipt",
          books.call<{ id: string }>("billing.collect", {
            account: ada.id,
            amount: 5_000,
          }).id,
        ],
      ] as const;
    const note = "Bizi tercih ettiğiniz için teşekkürler";
    // Issued before the choice and never printed until after it.
    const before = papers();
    const draft = books.draft("proforma", ada).id;
    const { choices, offered } = books.call<{
      choices: object;
      offered: string[];
    }>(DOCUMENT_CHOICE_CHANNELS.get, null);
    // No line has VAT on it: there is no column of it to leave out.
    expect(offered).toEqual(["logo", "phone", "signs", "note"]);
    const choose = (chosen: object) =>
      books.call(DOCUMENT_CHOICE_CHANNELS.save, { ...choices, ...chosen });
    choose({ signs: false, note });
    const shown = (page: string) => {
      const root = /<body[^>]*>\s*<[^>]*>/u.exec(page)?.[0] ?? "";
      return {
        note: page.includes(note),
        signs: !root.includes("hd-without-signs"),
      };
    };
    const all = (list: ReturnType<typeof papers>) =>
      Object.fromEntries(list.map(([is, id]) => [is, shown(html(is, id))]));
    const whole = { note: false, signs: true };
    expect(all(before)).toEqual({
      proforma: whole,
      invoice: whole,
      despatch: whole,
      receipt: whole,
    });
    const after = papers();
    const chosen = {
      proforma: { note: true, signs: false },
      invoice: { note: true, signs: true },
      despatch: { note: true, signs: false },
      receipt: { note: true, signs: true },
    };
    expect(all(after)).toEqual(chosen);
    // A draft follows the choice; the papers issued stay as they are.
    expect(shown(html("proforma", draft)).note).toBe(true);
    choose({});
    expect(shown(html("proforma", draft)).note).toBe(false);
    expect(all(after)).toEqual(chosen);
    books.call("core.undo");
    expect(all(before).invoice).toEqual(whole);
    // Saved by a version whose offer had the column: VAT stays under the lines.
    choose({ vat: false });
    expect(html("proforma", draft)).not.toMatch(
      /<body[^>]*>\s*<[^>]*hd-without-vat/u
    );
  });

  test("a paper is kept as it is issued, once; a look at one keeps nothing", () => {
    const books = openBilling();
    const kept = (): number =>
      books.read("SELECT 1 FROM doctemplate_print").length;
    const ada = books.account("Ada");
    const issued = {
      output: "invoice",
      record: books.issue("sales_invoice", ada),
    };
    const draft = {
      output: "invoice",
      record: books.draft("sales_invoice", ada).id,
    };
    expect(kept()).toBe(1);
    for (const item of [issued, draft]) books.call("outputs.render", item);
    books.call("outputs.merge", { items: [issued, draft] });
    books.call("outputs.keep", { items: [issued, draft] });
    expect(kept()).toBe(1);
  });

  test("a receipt prints on a page, or on the roll the company chose", () => {
    const books = openBilling();
    const { id } = books.call<{ id: string }>("billing.collect", {
      account: books.account("Ada").id,
      amount: 5_000,
      accept: ["over_debt"],
    });
    const item = { output: "receipt", record: id };
    const print = (asked: object = item) =>
      books.call<{ paper: string; widthMm: number }>("outputs.render", asked);
    expect(print()).toMatchObject({ paper: "A5" });
    books.call("core.settings.save", {
      key: "treasury.receiptRoll",
      value: true,
    });
    expect(print()).toMatchObject({ paper: "receipt-80", widthMm: 80 });
    expect(print({ ...item, layout: "A5" })).toMatchObject({ paper: "A5" });
    expect(books.call("outputs.merge", { items: [item, item] })).toMatchObject({
      paper: "receipt-80",
    });
  });

  test("a dispatch, a proforma, a receipt and a purchase by its seller's number", () => {
    const books = openBilling();
    const ada = books.account("Ada");
    const print = (output: string, record: string): Printed =>
      books.call("outputs.render", { output, record });
    const slip = books.issue("sales_dispatch", ada);
    expect(print("despatch", slip).title).toMatch(/^Sevk fişi SIR/u);
    // Named on a slip printed before it was known, and gone when it is cleared.
    const number = (value: string | null): string => {
      books.call("billing.dispatch.number", { id: slip, number: value });
      return print("despatch", slip).html;
    };
    expect(number("IRS2026000000007")).toContain("IRS2026000000007");
    expect(number("B-000451")).toContain("B-000451");
    expect(number(null)).not.toContain("B-000451");
    expect(
      books.refused("billing.dispatch.number", {
        id: books.issue("sales_invoice", ada),
        number: "B-1",
      })
    ).not.toBeNull();
    expect(print("proforma", books.issue("proforma", ada)).title).toMatch(
      /^Proforma fatura PRF/u
    );
    const bill = books.issue("purchase_invoice", ada, { externalRef: "DMR-7" });
    const { html } = print("invoice", bill);
    expect(html).toContain("DMR-7");
    expect(html).not.toContain("Önceki borcunuz");
    const { id } = books.call<{ id: string }>("billing.collect", {
      account: ada.id,
      amount: 5_000,
      accept: ["over_debt"],
    });
    expect(print("receipt", id).html).toContain("50,00 TL");
    expect(print("invoice", books.draft("sales_invoice", ada).id).title).toBe(
      "Satış faturası Taslak · Ada"
    );
    expect(
      books.refused("outputs.render", { output: "invoice", record: NOWHERE })
        ?.code
    ).toBe("NOT_FOUND");
  });

  test("a printed line adds up on its own prices, and without VAT on the company's own form", () => {
    const books = openBilling();
    const ada = books.account("Ada");
    const id = books.issue("sales_invoice", ada, {
      pricesIncludeVat: true,
      lines: [
        {
          description: "Kahve",
          quantity: 30_000,
          unitPrice: 1_200_000,
          vatRate: 2_000,
        },
        {
          description: "Şeker",
          quantity: 20_000,
          unitPrice: 600_000,
          vatRate: 2_000,
          discountRates: [1_000],
        },
      ],
    });
    const cells = (layout: string): string =>
      books
        .call<Printed>("outputs.render", {
          output: "invoice",
          record: id,
          layout,
        })
        .html.replace(/<style[\s\S]*?<\/style>|<[^>]+>/gu, " ")
        .replace(/\s+/gu, " ");
    // With VAT in the prices: 3 × 120 = 360; 2 × 60 − 12 = 108. The form is without VAT and has no
    // place for a discount: 3 × 100 = 300, 2 × 45 = 90.
    expect(cells("A4")).toMatch(/Kahve.*120,00.*360,00.*Şeker.*60,00.*108,00/u);
    expect(cells("form")).toMatch(
      /Kahve.*100,00.*300,00.*Şeker.*45,00.*90,00/u
    );
    expect(cells("form")).not.toMatch(/Kahve [^Ş]*120,00/u);
  });

  test("the company's own form takes the values alone, moved where its printer needs them", () => {
    const books = openBilling();
    const { call, issue, refused } = books;
    const ada = books.account("Ada", { address: "Çarşı Cd. 5", city: "Bursa" });
    const line = {
      description: "Taşıma",
      quantity: 10_000,
      unitPrice: 1_000_000,
      vatRate: 2_000,
      withholding: { code: "624" },
      stopajRate: 300,
    };
    const id = issue("sales_invoice", ada, { lines: [line] });
    const form = (record: string): Printed =>
      call("outputs.render", { output: "invoice", record, layout: "form" });
    const printed = form(id);
    expect(printed.widthMm).toBe(210);
    expect(printed.html).toContain("Çarşı Cd. 5");
    // What is withheld comes off: the sums written on the form make its last one.
    const { document } = call<{ document: CommercialDocument }>(
      "billing.document.view",
      { id }
    );
    const { otherTaxes, totals } = document;
    expect(otherTaxes).toEqual([
      { name: "Gelir vergisi stopajı", amount: -totals.stopajTotal },
    ]);
    expect(
      totals.subtotal +
        totals.vatTotal -
        totals.withholdingTotal -
        totals.stopajTotal
    ).toBe(totals.payable);
    for (const amount of [-totals.withholdingTotal, -totals.stopajTotal])
      expect(printed.html).toContain(formatMoney(amount as Kurus, "TRY"));
    expect(printed.html).not.toContain("Önceki borcunuz");
    expect(form("hizalama").html).toContain("Vergi dairesi ve numarası");
    call("core.settings.save", {
      key: "billing.invoiceForm",
      value: {
        paper: "A5",
        page: { xMm: 2, yMm: -1.5 },
        parts: { lines: { xMm: 0, yMm: 4 } },
      },
    });
    expect(form(id).widthMm).toBe(148);
    const long = issue("sales_invoice", ada, {
      lines: Array.from({ length: 11 }, () => line),
    });
    expect(
      refused("outputs.render", {
        output: "invoice",
        record: long,
        layout: "form",
      })
    ).toMatchObject({ code: "BLOCKED" });
    const euro = books.account("Euro", { currency: "EUR" });
    const bill = issue("sales_invoice", euro, {
      currency: "EUR",
      rate: 50_000_000,
      lines: [
        { ...line, withholding: null, stopajRate: null, unitCode: "C62" },
      ],
    });
    expect(form(bill).html).toContain("EUR");
  });
});
