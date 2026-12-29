import { describe, expect, test } from "vitest";

import { openBooks } from "../support/books";

// What somebody who knows no accounting does at the till: a mistake is asked about, or put right
// in its place, and nothing says that money came when none did.

type View = {
  readonly state: string;
  readonly isCopyable: boolean;
  readonly paidMoney: number;
  readonly document: {
    readonly id: string;
    readonly version: number;
    readonly accountId: string;
    readonly lines: readonly {
      readonly id: string;
      readonly quantity: number;
      readonly unitPrice: number;
    }[];
  };
};

const openShop = () => {
  const books = openBooks();
  const { call, list, state } = books;
  const ada = books.account("Ada");
  const issue = (type = "sales_invoice", input: object = {}): string => {
    const draft = call<{ id: string; version: number }>(
      "billing.document.write",
      {
        type,
        date: "2026-12-22",
        accountId: ada.id,
        lines: [
          {
            description: "Bakım",
            quantity: 10_000,
            unitCode: "C62",
            unitPrice: 10_000_000,
            vatRate: 2_000,
          },
        ],
        ...input,
      }
    );
    call("billing.invoice.issue", draft);
    return draft.id;
  };
  const view = (id: string): View => call("billing.document.view", { id });
  return {
    ...books,
    ada,
    issue,
    view,
    balance: (): number => Number(state(ada)["balance"]),
    till: (): number =>
      list("treasury.account", { filters: { kind: ["cash"] } }).reduce(
        (sum, row) => sum + Number(row["balance"]),
        0
      ),
    tab: (...states: string[]): string[] =>
      list("billing.document", { filters: { state: states } }).map(
        ({ id }) => id
      ),
    /** Everything of an invoice comes back. */
    giveBack: (id: string): string => {
      const back = call<{ id: string }>("billing.invoice.return", { id }).id;
      call("billing.invoice.issue", {
        id: back,
        version: view(back).document.version,
      });
      return back;
    },
  };
};

describe("an invoice given back", () => {
  test("is not told as paid: no money came for it", () => {
    const { giveBack, issue, tab, view } = openShop();
    const id = issue();
    giveBack(id);
    expect(view(id).state).toBe("returned");
    expect(tab("paid")).not.toContain(id);
    expect(tab("returned")).toEqual([id]);
    const open = issue();
    expect(tab("cancelled", "returned")).not.toContain(open);
  });

  test("one that was paid stands as paid until something comes back", () => {
    const { ada, call, issue, tab, view } = openShop();
    const id = issue();
    call("billing.collect", { account: ada.id, amount: 120_000, document: id });
    expect(view(id).state).toBe("paid");
    expect(tab("paid")).toEqual([id]);
    expect(tab("returned")).toEqual([]);
  });
});

describe("cancelling an invoice that was paid", () => {
  const paid = () => {
    const shop = openShop();
    const id = shop.issue();
    shop.call("billing.collect", {
      account: shop.ada.id,
      amount: 50_000,
      document: id,
    });
    return { ...shop, id };
  };

  test("asks what became of the money, and writes nothing until it is said", () => {
    const { id, refused, till, view } = paid();
    expect(view(id).paidMoney).toBe(50_000);
    expect(refused("billing.document.cancel", { id })).toMatchObject({
      code: "INVALID",
      fields: [{ field: "money" }],
    });
    expect(view(id).state).toBe("partial");
    expect(till()).toBe(50_000);
  });

  test("handed back, it leaves the till and nothing is owed either way", () => {
    const { balance, call, id, till, view } = paid();
    call("billing.document.cancel", { id, money: "returned" });
    expect(view(id).state).toBe("cancelled");
    expect(till()).toBe(0);
    expect(balance()).toBe(0);
  });

  test("paid in parts, it is handed back whole from the place that is said", () => {
    const { balance, call, id, list, save, till, view } = paid();
    const { id: bank } = save("treasury.account", {
      name: "Banka",
      kind: "bank",
      opening_balance: 200_000,
    });
    call("billing.collect", {
      account: view(id).document.accountId,
      amount: 20_000,
      document: id,
    });
    expect(till()).toBe(70_000);
    call("billing.document.cancel", { id, money: "returned", place: bank });
    expect([view(id).state, till(), balance()]).toEqual([
      "cancelled",
      70_000,
      0,
    ]);
    expect(
      list("treasury.account").find((row) => row.id === bank)?.["balance"]
    ).toBe(130_000);
  });

  test("handed back from a till that holds less, it asks first", () => {
    const { ada, call, id, refused, till, view } = paid();
    call("billing.pay", {
      account: ada.id,
      amount: 30_000,
      accept: ["over_debt"],
    });
    const input = { id, money: "returned" };
    expect(refused("billing.document.cancel", input)).toMatchObject({
      details: { accept: "insufficient_balance" },
    });
    expect([view(id).state, till()]).toEqual(["partial", 20_000]);
    call("billing.document.cancel", {
      ...input,
      accept: ["insufficient_balance"],
    });
    expect([view(id).state, till()]).toEqual(["cancelled", -30_000]);
  });

  test("kept, it waits on the account for the next invoice", () => {
    const { balance, call, id, issue, till, view } = paid();
    call("billing.document.cancel", { id, money: "kept" });
    expect(till()).toBe(50_000);
    expect(balance()).toBe(-50_000);
    expect(view(issue())).toMatchObject({ state: "partial" });
  });

  test("one nobody paid for asks nothing", () => {
    const { balance, call, issue } = openShop();
    call("billing.document.cancel", { id: issue() });
    expect(balance()).toBe(0);
  });
});

test("a cancelled invoice is written again with its lines, to be put right and issued", () => {
  const { ada, call, issue, refused, view } = openShop();
  const id = issue();
  call("billing.document.cancel", { id });
  const again = view(call<{ id: string }>("billing.document.copy", { id }).id);
  expect(again).toMatchObject({
    state: "draft",
    document: {
      accountId: ada.id,
      lines: [{ quantity: 10_000, unitPrice: 10_000_000 }],
    },
  });
  // Nothing of the old one moves with it.
  expect(view(id).state).toBe("cancelled");
  const back = call<{ id: string }>("billing.invoice.return", {
    id: issue(),
  }).id;
  expect(view(back).isCopyable).toBe(false);
  expect(refused("billing.document.copy", { id: back })?.code).toBe(
    "WRONG_STATUS"
  );
});

test("the VAT summary ends with what is owed to the state", () => {
  const { call, giveBack, issue } = openShop();
  giveBack(issue());
  issue();
  issue("purchase_invoice", {
    externalRef: "T-1",
    lines: [
      {
        description: "Mal",
        quantity: 10_000,
        unitCode: "C62",
        unitPrice: 4_000_000,
        vatRate: 2_000,
      },
    ],
  });
  const owed = call<{ rows: { values: Record<string, unknown> }[] }>(
    "dashboard.report.page",
    { id: "billing.vat", request: {} }
  ).rows.map(({ values }) => values["owed_vat"]);
  // Two sales of 200 lira VAT on one row, one of them given back, and 80 lira paid to a supplier.
  expect([...owed].sort((a, b) => Number(a) - Number(b))).toEqual([
    -20_000, -8_000, 40_000,
  ]);
});

describe("what is unusual is asked, and pressing again is the yes", () => {
  type Refused = {
    readonly message: string;
    readonly details: { readonly accept?: string };
    readonly fields: readonly { readonly field: string }[];
  };
  const refused = (
    shop: Pick<ReturnType<typeof openShop>, "refused">,
    channel: string,
    input: unknown
  ): Refused => {
    const given = shop.refused(channel, input);
    if (given === null) throw new Error(`${channel} was not refused`);
    return given as Refused;
  };
  const line = (quantity: number, more: object = {}) => ({
    description: "Bakım",
    quantity: quantity * 10_000,
    unitCode: "C62",
    unitPrice: 10_000_000,
    vatRate: 2_000,
    ...more,
  });
  const draftOf = (shop: ReturnType<typeof openShop>, input: object) =>
    shop.call<{ id: string; version: number }>("billing.document.write", {
      type: "sales_invoice",
      date: "2026-12-22",
      accountId: shop.ada.id,
      lines: [line(1)],
      ...input,
    });

  test("more collected than is owed", () => {
    const shop = openShop();
    shop.issue();
    const input = { account: shop.ada.id, amount: 9_999_900 };
    const { details, message } = refused(shop, "billing.collect", input);
    expect(details.accept).toBe("over_debt");
    expect(message).toContain("alacağı olarak yazılsın mı?");
    expect(shop.till()).toBe(0);
    shop.call("billing.collect", { ...input, accept: ["over_debt"] });
    expect(shop.till()).toBe(9_999_900);
  });

  test("money for a day that has not come is not written at all", () => {
    const shop = openShop();
    shop.issue();
    const { details, fields } = refused(shop, "billing.collect", {
      account: shop.ada.id,
      amount: 100,
      date: "2030-05-05",
    });
    expect(details.accept).toBeUndefined();
    expect(fields).toMatchObject([{ field: "date" }]);
  });

  test("an invoice of a day that has not come", () => {
    const shop = openShop();
    const draft = draftOf(shop, { date: "2030-05-05" });
    expect(refused(shop, "billing.invoice.issue", draft).message).toBe(
      "Belgenin tarihi 05.05.2030; henüz gelmedi. Yine de kesilsin mi?"
    );
    shop.call("billing.invoice.issue", { ...draft, accept: ["future_date"] });
    expect(shop.view(draft.id).state).toBe("open");
  });

  test("more sold than the stock has, once its stock is kept", () => {
    const shop = openShop();
    const screw = shop.product("Vida", { track_stock: true });
    const [goods] = shop.call<{ variant: string }[]>("billing.goods.find", {
      search: "Vida",
    });
    const lines = [
      line(500, {
        description: "Vida",
        item: { type: "product.variant", id: goods?.variant },
      }),
    ];
    shop.call("catalog.stock.enter", { product: screw.id, quantity: 220_000 });
    const draft = draftOf(shop, { lines });
    expect(refused(shop, "billing.invoice.issue", draft).message).toBe(
      "Vida: stokta 22 var, 500 çıkıyor. Yine de kesilsin mi?"
    );
    // Refused, nothing of it stayed: the same draft is issued with the yes.
    expect(shop.view(draft.id).state).toBe("draft");
    shop.call("billing.invoice.issue", { ...draft, accept: ["over_stock"] });
    expect(shop.view(draft.id).state).toBe("open");
  });

  test("a cheque whose day is behind", () => {
    const shop = openShop();
    const input = {
      account: shop.ada.id,
      items: [
        {
          kind: "cheque",
          number: "123",
          due_date: "2020-01-01",
          amount: 100_000,
          bank: "Ziraat",
        },
      ],
    };
    expect(refused(shop, "cheques.receive", input).message).toBe(
      "123 numaralı evrakın vadesi 01.01.2020, geçmiş bir gün. Doğru mu?"
    );
    shop.call("cheques.receive", { ...input, accept: ["past_due"] });
    expect(shop.list("cheques.cheque")).toHaveLength(1);
  });

  test("the last day's end is taken back, and closed again on a paper of its own", () => {
    const shop = openShop();
    shop.issue();
    shop.call("billing.collect", { account: shop.ada.id, amount: 100_000 });
    const session = (): string =>
      shop
        .call<{
          tills: { summary: { session: { id: string } } | null }[];
        }>("treasury.session.read")
        .tills.flatMap(({ summary }) =>
          summary === null ? [] : [summary.session.id]
        )[0] as string;
    const id = session();
    const paper = (): string =>
      shop.call<{ html: string }>("outputs.render", {
        output: "cash-close",
        record: id,
      }).html;
    shop.call("treasury.session.close", {
      counts: [{ session: id, counted: 90_000, note: "Yanlış saydım" }],
    });
    expect(shop.till()).toBe(90_000);
    expect(paper()).toContain("Yanlış saydım");
    expect(shop.call("treasury.session.list", {})).toMatchObject({
      rows: [{ id, isLast: true }],
    });
    shop.call("treasury.session.reopen", { session: id });
    expect(shop.till()).toBe(100_000);
    expect(session()).toBe(id);
    shop.call("treasury.session.close", {
      counts: [{ session: id, counted: 100_000 }],
    });
    expect(paper()).not.toContain("Yanlış saydım");
  });
});

test("asks before a second card is opened under the same name and number", () => {
  const books = openBooks();
  const kind = "customer";
  books.call("party.account:save", {
    name: "Hasan Bakkal",
    phone: "0533 111 22 33",
    kind,
  });
  const again = { name: "HASAN BAKKAL", phone: "05331112233", kind };
  expect(() => books.call("party.account:save", again)).toThrow(
    "zaten kayıtlı"
  );
  // With no name there is no one to be the same as: the form says what is missing.
  expect(
    books.refused("party.account:save", { phone: again.phone, kind })
  ).toMatchObject({ fields: [{ field: "name" }] });
  expect(books.list("party.account")).toHaveLength(1);
  books.call("party.account:save", { ...again, accept: ["same_person"] });
  expect(books.list("party.account")).toHaveLength(2);
});
