import { newId } from "@handijitcom/data";
import type { TestWorldOptions } from "@handijitcom/engine-bookkeeping-and-finance/testing";
import { describe, expect, test } from "vitest";

import { openBooks } from "../support/books";

const TODAY = "2026-12-22";
type Id = { readonly id: string };
type Entered = { readonly bordro: string; readonly ids: string[] };
type View = {
  readonly cheque: { readonly status: string };
  readonly next: string[];
  readonly bankLiability: number | null;
  readonly presentedUntil: string | null;
  readonly events: Record<string, unknown>[];
};

const openPortfolio = (options: TestWorldOptions = {}) => {
  const books = openBooks(options);
  const { call, save } = books;
  const bank = save("treasury.account", { name: "Halkbank", kind: "bank" });
  const till = save("treasury.account", {
    name: "Merkez kasa",
    kind: "cash",
    opening_balance: 500_000,
  });
  const item = (values: object = {}) => ({
    kind: "cheque",
    number: "A-100",
    bank: "Akbank",
    branch: "Bursa",
    drawer: "Ada Ltd.",
    due_date: "2027-01-15",
    amount: 5_000_000,
    ...values,
  });
  const take = (account: Id, ...items: object[]): Entered =>
    call("cheques.receive", {
      account: account.id,
      items: (items.length === 0 ? [{}] : items).map(item),
    });
  return {
    ...books,
    bank,
    till,
    item,
    take,
    give: (account: Id, values: object = {}): Entered =>
      call("cheques.issue", { account: account.id, items: [item(values)] }),
    move: (id: string, to: string, more: object = {}) =>
      call<{ bordro: string }>("cheques.move", { ids: [id], to, ...more }),
    view: (id: string): View => call("cheques.view", { id }),
    balanceOf: (account: Id): number =>
      (books.state(account as never) as unknown as { balance: number }).balance,
    moneyIn: (account: Id): number =>
      Number(books.get("treasury.account", account.id)["balance"]),
    print: (output: string, record: string, layout?: string) => {
      const answer = books.answer<{
        readonly code?: string;
        readonly value?: { readonly html: string; readonly title: string };
      }>("outputs.render", {
        output,
        record,
        ...(layout === undefined ? {} : { layout }),
      });
      return { code: answer.code, ...answer.value };
    },
  };
};

describe("the portfolio", () => {
  test("a paper without a name on it is the cari's own on every list and print", () => {
    const books = openPortfolio();
    const { bordro } = books.take(books.account("Ada"), { drawer: "" });
    expect(books.list("cheques.cheque")).toMatchObject([{ drawer: "Ada" }]);
    expect(
      books.call("dashboard.report.page", {
        id: "cheques.portfolio",
        request: { filters: {} },
      })
    ).toMatchObject({ rows: [{ values: { drawer: "Ada" } }] });
    // Once as the cari of the bordro, once as whose cheque it is.
    expect(
      books.print("bordro", bordro).html?.match(/>Ada</gu)?.length
    ).toBeGreaterThan(1);
  });

  test("a report never adds what comes in to what goes out", () => {
    const books = openPortfolio();
    books.take(books.account("Ada"));
    const { rows } = books.call("dashboard.report.page", {
      id: "cheques.portfolio",
      request: { filters: {} },
    }) as { rows: { values: Record<string, unknown> }[] };
    expect(rows).toMatchObject([
      { values: { to_collect: 5_000_000, to_pay: null } },
    ]);
  });

  // S07 of the engine document.
  test("taken, sent to the bank, dishonoured, followed up and collected after all", () => {
    const books = openPortfolio();
    const { balanceOf, bank, call, list, moneyIn, move, refused, take, view } =
      books;
    const ada = books.account("Ada", { opening_balance: 5_000_000 });
    const {
      bordro,
      ids: [id = ""],
    } = take(ada);
    expect(balanceOf(ada)).toBe(0);
    expect(
      call("party.account.debtors", {}) as { rows: unknown[] }
    ).toMatchObject({ rows: [] });
    expect(list("cheques.cheque")).toMatchObject([
      {
        number: "A-100",
        party_name: "Ada",
        place: "Portföy",
        status: "in_portfolio",
      },
    ]);
    expect(books.print("bordro", bordro)).toMatchObject({
      title: expect.stringContaining("Giriş bordrosu") as string,
      html: expect.stringContaining("50.000,00") as string,
    });
    // It waits for its day in Vadeler, as money to collect.
    expect(list("schedules.due")).toMatchObject([
      {
        kind: "cheque",
        name: "Ada",
        reference: "A-100",
        due_date: "2027-01-15",
        open_amount: 5_000_000,
      },
    ]);
    move(id, "sent_for_collection", { place: bank.id });
    expect(books.get("cheques.cheque", id)).toMatchObject({
      place: "Bankada tahsilde · Halkbank",
    });
    expect(refused("cheques.move", { ids: [id], to: "endorsed" })?.code).toBe(
      "WRONG_STATUS"
    );
    expect(view(id)).toMatchObject({
      bankLiability: 1_635_000,
      presentedUntil: "2027-01-25",
    });
    const bounce = { ids: [id], to: "bounced" };
    expect(refused("cheques.move", bounce)).toMatchObject({
      fields: [{ field: "bank_note" }],
    });
    expect(
      refused("cheques.move", { ...bounce, bank_note: "Karşılığı yoktur" })
    ).toMatchObject({ fields: [{ field: "bank_liability" }] });
    move(id, "bounced", {
      bank_note: "Karşılığı yoktur",
      bank_liability: 1_635_000,
      fee: 5_000,
    });
    expect([balanceOf(ada), moneyIn(bank)]).toEqual([5_000_000, -5_000]);
    expect(list("schedules.due")).toMatchObject([{ kind: "opening" }]);
    const report = () =>
      call<{ rows: { values: object }[] }>("dashboard.report.page", {
        id: "cheques.dishonoured",
        request: { filters: {} },
      }).rows.map(({ values }) => values);
    expect(report()).toMatchObject([
      {
        number: "A-100",
        bank_note: "Karşılığı yoktur",
        bank_liability: 1_635_000,
        dishonoured_on: TODAY,
      },
    ]);
    move(id, "in_follow_up", { note: "Avukata verildi" });
    move(id, "collected", { place: bank.id });
    expect([balanceOf(ada), moneyIn(bank)]).toEqual([0, 4_995_000]);
    expect(report()).toEqual([]);
    expect(view(id).events).toHaveLength(5);

    // The last step was a mistake: the cheque is with the lawyer and the debt stands again.
    expect(call("cheques.takeBack", { id, reason: "Yanlış evrak" })).toEqual({
      status: "in_follow_up",
    });
    expect([balanceOf(ada), moneyIn(bank)]).toEqual([5_000_000, -5_000]);
    expect(view(id).events.at(-1)).toMatchObject({
      isReversal: true,
      note: "Yanlış evrak",
    });
    expect(view(id).events.at(-2)).toMatchObject({
      isTakenBack: true,
      place: "Halkbank",
    });
  });

  test("an entry taken back frees its number, and the statement names the cheque", () => {
    const books = openPortfolio();
    const { balanceOf, call, list, refused, take } = books;
    const ada = books.account("Ada");
    const {
      ids: [id = ""],
    } = take(ada);
    expect(call("party.account.statement", { account: ada.id })).toMatchObject({
      rows: [{ label: "Çek A-100" }],
    });
    expect(
      refused("cheques.receive", {
        account: ada.id,
        items: [books.item()],
      })?.code
    ).toBe("CONFLICT");
    expect(call("cheques.takeBack", { id })).toEqual({ status: null });
    expect(balanceOf(ada)).toBe(0);
    expect(list("cheques.cheque")).toEqual([]);
    take(ada);
    expect(
      list("cheques.cheque", {
        search: "akbank",
        sort: { field: "amount", direction: "desc" },
        filters: {
          status: ["in_portfolio"],
          direction: ["received"],
          kind: ["cheque"],
          account: [ada.id],
          date: { from: "2027-01-01", to: "2027-01-31" },
        },
      })
    ).toHaveLength(1);
    const [row] = list("cheques.cheque");
    expect(
      refused("cheques.cheque:save", {
        id: row?.id,
        version: row?.version,
        note: "x",
      })?.code
    ).toBe("WRONG_STATUS");
    expect(refused("cheques.cheque:get", newId())?.code).toBe("NOT_FOUND");
    expect(JSON.stringify(call("shell.search", { text: "A-100" }))).toContain(
      "Çek A-100"
    );
  });

  test("found by its own words, its cari's and the cari's phone, together or alone", () => {
    const books = openPortfolio();
    books.take(books.account("Ada Yapı", { phone: "0532 555 12 34" }));
    books.take(books.account("Bora", { phone: "0533 555 99 88" }), {
      number: "B-200",
      drawer: "",
    });
    const found = (search: string): unknown[] =>
      books.list("cheques.cheque", { search }).map(({ number }) => number);
    for (const search of [
      "ada yapı",
      "a-100 yapı",
      "05325551234",
      "0532 555 12 34",
      "1234 akbank",
    ])
      expect({ search, found: found(search) }).toEqual({
        search,
        found: ["A-100"],
      });
    expect(found("b-200 yapı")).toEqual([]);
    expect(found("akbank")).toHaveLength(2);
  });

  test("endorsed to a supplier, in the cheque's own currency", () => {
    const books = openPortfolio();
    const { balanceOf, move, refused, take, view } = books;
    const ada = books.account("Ada", { credit_limit: 6_000_000 });
    const ova = books.account("Ova", { kind: "supplier" });
    const abroad = books.account("Hans", { kind: "both", currency: "EUR" });
    const {
      ids: [id = ""],
    } = take(ada);
    expect(
      refused("cheques.move", { ids: [id], to: "endorsed", account: abroad.id })
    ).toMatchObject({ fields: [{ field: "account" }] });
    move(id, "endorsed", { account: ova.id });
    expect(balanceOf(ova)).toBe(5_000_000);
    expect(view(id).events.at(-1)).toMatchObject({ party: "Ova" });
    // Paid by the cari, answered for by us: it still counts in the cari's risk.
    expect(
      books.call("party.risk.check", { account: ada.id, amount: 6_100_000 })
    ).toMatchObject({ exceeded: true });
    expect(
      books.call("party.risk.check", { account: abroad.id })
    ).toMatchObject({ exceeded: false });

    const euro = { kind: "cheque", account: abroad.id };
    expect(
      refused("cheques.receive", { ...euro, items: [books.item()] })
    ).toMatchObject({ fields: [{ field: "rate" }] });
    const {
      ids: [foreign = ""],
    } = books.call<Entered>("cheques.receive", {
      ...euro,
      rate: 50_000_000,
      items: [books.item({ number: "E-1", amount: 10_000 })],
    });
    expect(view(foreign)).toMatchObject({
      bankLiability: null,
      cheque: { currency: "EUR", amountBase: 500_000 },
    });
    const bank = books.save("treasury.account", {
      name: "Euro",
      kind: "bank",
      currency: "EUR",
    });
    move(foreign, "collected", { place: bank.id, rate: 51_000_000 });
    expect(books.moneyIn(bank)).toBe(10_000);
    expect(refused("cheques.view", { id: "yok" })?.code).toBe("NOT_FOUND");
    expect(
      refused("cheques.receive", { account: "yok", items: [books.item()] })
        ?.code
    ).toBe("NOT_FOUND");
  });

  test("the bank's share is not suggested for a day before the known limit", () => {
    const books = openPortfolio({
      now: () => Date.parse("2022-12-01T09:00:00Z"),
    });
    const [id = ""] = books.take(books.account("Ada"), {
      due_date: "2022-12-12",
    }).ids;
    expect(books.view(id)).toMatchObject({ bankLiability: null });
  });

  test("several at once, but a dishonoured cheque alone", () => {
    const books = openPortfolio();
    const { bank, call, refused, take } = books;
    const ada = books.account("Ada");
    const { ids } = take(
      ada,
      { number: "1" },
      { number: "2" },
      { number: "S1", kind: "promissory_note", bank: null },
      { number: "S2", kind: "promissory_note", bank: null }
    );
    expect(
      refused("cheques.receive", {
        account: ada.id,
        items: [books.item({ number: "3", bank: " " })],
      })
    ).toMatchObject({ fields: [{ field: "items.0.bank" }] });
    const { bordro } = call<Entered>("cheques.move", {
      ids,
      to: "sent_for_collection",
      place: bank.id,
    });
    expect(books.print("bordro", bordro)).toMatchObject({
      title: expect.stringContaining("Tahsil") as string,
      html: expect.stringContaining("Halkbank") as string,
    });
    expect(
      refused("cheques.move", { ids: ids.slice(0, 2), to: "bounced" })
    ).toMatchObject({ fields: [{ field: "ids" }] });
    // A note has no bank behind it: nothing of one is asked.
    call("cheques.move", { ids: ids.slice(2), to: "bounced" });
    expect(books.view(ids[2] ?? "")).toMatchObject({
      cheque: { status: "bounced" },
      bankLiability: null,
      presentedUntil: null,
    });
    const page = (grouping: string | null) =>
      call<{ rows: { values: object }[] }>("dashboard.report.page", {
        id: "cheques.portfolio",
        request: { filters: {}, grouping },
      }).rows;
    expect(page(null)).toHaveLength(2);
    expect(page("month")).toMatchObject([
      { values: { month: "01.2027", to_collect: 10_000_000 } },
    ]);
  });

  test("given to a supplier, paid from the till, its day not put off", () => {
    const books = openPortfolio();
    const { balanceOf, call, give, list, move, moneyIn, refused, till } = books;
    const ova = books.account("Ova", { kind: "supplier" });
    const {
      ids: [id = ""],
    } = give(ova, { amount: 100_000, due_date: TODAY });
    expect(balanceOf(ova)).toBe(100_000);
    expect(list("schedules.due")).toMatchObject([
      { direction: "payable", kind: "cheque" },
    ]);
    expect(call("dashboard.today", {})).toMatchObject({
      dues: { payable: { today: 100_000 } },
    });
    expect(
      refused("schedules.postpone", {
        id,
        dueDate: "2027-02-01",
        reason: "Rica ettiler",
      })
    ).toMatchObject({ code: "INVALID" });
    move(id, "paid", { place: till.id });
    expect(moneyIn(till)).toBe(400_000);
    expect(list("schedules.due")).toEqual([]);
  });

  test("a late cheque in the portfolio is no debt of a lateness letter", () => {
    const books = openPortfolio();
    const ada = books.account("Ada");
    books.take(ada, { due_date: "2026-12-23" });
    books.later(5);
    expect(books.print("lateness-letter", ada.id).code).toBe("WRONG_STATUS");
  });
});

describe("the printed forms", () => {
  test("a cheque on the bank's leaf, where Cihazlar puts it", () => {
    const books = openPortfolio();
    const { call, give, print, refused, take } = books;
    const ova = books.account("Ova Tarım", { kind: "supplier" });
    const {
      ids: [id = ""],
    } = give(ova, { amount: 123_450 });
    expect(print("cheque-print", id)).toMatchObject({
      title: "Çek yaprağı · A-100",
      html: expect.stringMatching(
        /15\.01\.2027[\s\S]*Ova Tarım[\s\S]*#1\.234,50#/u
      ) as string,
    });
    const form = {
      widthMm: 180,
      heightMm: 75,
      page: { xMm: 1, yMm: 0 },
      parts: { date: { xMm: 3, yMm: -2 } },
    };
    expect(
      refused("core.settings.save", {
        key: "cheques.chequeForm",
        value: { ...form, widthMm: 10 },
      })
    ).not.toBeNull();
    call("core.settings.save", { key: "cheques.chequeForm", value: form });
    expect(print("cheque-print", "hizalama").html).toContain("Lehtar");
    const {
      ids: [ours = ""],
    } = take(books.account("Ada"), { number: "B" });
    expect(print("cheque-print", ours).code).toBe("BLOCKED");
    const abroad = books.account("Hans", { kind: "supplier", currency: "EUR" });
    const {
      ids: [euro = "", note = ""],
    } = call<Entered>("cheques.issue", {
      account: abroad.id,
      rate: 50_000_000,
      items: [
        books.item({ number: "E" }),
        books.item({ number: "N", kind: "promissory_note", bank: null }),
      ],
    });
    expect(print("cheque-print", euro).code).toBe("BLOCKED");
    expect(print("promissory-note", note).code).toBe("BLOCKED");
    expect(print("promissory-note", id).code).toBe("BLOCKED");
    expect(print("bordro", "yok").code).toBe("NOT_FOUND");
  });

  test("a note always names whom it is paid to; a consumer's is not to order", () => {
    const books = openPortfolio();
    const { call, give, print, take } = books;
    const note = {
      kind: "promissory_note",
      bank: null,
      issue_date: "2026-12-01",
      amount: 240_000,
    };
    const person = books.account("Ayşe Kaya", {
      tax_profile: "consumer",
      city: "Bursa",
    });
    const firm = books.account("Ada Ltd.", { tax_profile: "company" });
    const [hers = ""] = take(person, { ...note, number: "S1" }).ids;
    const [theirs = ""] = take(firm, { ...note, number: "S2" }).ids;
    expect(print("promissory-note", hers).code).toBe("BLOCKED");
    call("core.company.save", { name: "Örnek İşletme", city: "Bursa" });
    const consumer = print("promissory-note", hers).html;
    expect(consumer).toContain("BONO");
    expect(consumer).toContain("Emre yazılı değildir.");
    expect(consumer).toContain("Ayşe Kaya");
    expect(print("promissory-note", theirs).html).toContain("veya emrine");
    const [ours = ""] = give(firm, {
      ...note,
      number: "S3",
      issue_date: null,
    }).ids;
    expect(print("promissory-note", ours).html).toMatch(
      /tarihinde Ada Ltd\. veya emrine/u
    );
  });
});
