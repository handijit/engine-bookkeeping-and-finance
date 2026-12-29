import { describe, expect, it } from "vitest";

import { openBooks } from "../support/books";

const TODAY = "2026-12-22";

const openTreasury = () => {
  const books = openBooks();
  const till = books.save("treasury.account", {
    name: "Merkez kasa",
    kind: "cash",
    opening_balance: 100_000,
  });
  const bank = books.save("treasury.account", {
    name: "Ziraat",
    kind: "bank",
    iban: "TR330006100519786457841326",
  });
  const rent = books.save("treasury.category", { name: "Kira" });
  const interest = books.save("treasury.category", {
    name: "Faiz geliri",
    kind: "income",
  });
  const balance = (id: string): number =>
    books.get("treasury.account", id)["balance"] as unknown as number;
  const spend = (amount: number, values: object = {}): { id: string } =>
    books.call("treasury.quickExpense", {
      account: till.id,
      category: rent.id,
      amount,
      ...values,
    });
  const report = (id: string, request: object = {}) =>
    books
      .call<{ rows: { values: Record<string, unknown> }[] }>(
        "dashboard.report.page",
        { id, request }
      )
      .rows.map(({ values }) => values);
  return { ...books, till, bank, rent, interest, balance, spend, report };
};

describe("the tills, banks and cards", () => {
  it("opens an account with what it holds, a card with what is owed on it", () => {
    const books = openTreasury();
    expect(books.balance(books.till.id)).toBe(100_000);
    const card = books.save("treasury.account", {
      name: "Şirket kartı",
      kind: "credit_card",
      opening_balance: 30_000,
      credit_limit: 200_000,
      interest_rate: 425,
      renewal_on: "2027-06-01",
    });
    expect(card).toMatchObject({
      balance: -30_000,
      available: 170_000,
      interest_rate: 425,
      renewal_on: "2027-06-01",
    });
    const raised = books.save(
      "treasury.account",
      { credit_limit: 300_000 },
      card
    );
    expect(raised).toMatchObject({ available: 270_000, interest_rate: 425 });
    expect(
      books.save("treasury.account", { interest_rate: 500 }, raised)
    ).toMatchObject({ interest_rate: 500, renewal_on: "2027-06-01" });
    expect(books.report("treasury.credit")).toMatchObject([
      { name: "Şirket kartı", debt: 30_000, remaining: 270_000 },
    ]);
  });

  it("answers that a record that is not there is not there", () => {
    const books = openTreasury();
    const id = "01890000-0000-7000-8000-000000000000";
    for (const channel of ["account", "category", "movement"])
      expect(
        books.refused(`treasury.${channel}:remove`, { id, version: 1 })
      ).toMatchObject({ code: "NOT_FOUND" });
    expect(
      books.save("treasury.account", { name: "Kart", kind: "credit_card" })
    ).toMatchObject({ interest_rate: null, renewal_on: null, available: null });
  });

  it("shows an account's last lines first, each with what stood after it", () => {
    const books = openTreasury();
    books.spend(10_000);
    books.spend(5_000);
    const page = (offset: number) =>
      books.call("treasury.account.statement", {
        account: books.till.id,
        offset,
        limit: 2,
      });
    expect(page(0)).toMatchObject({
      total: 3,
      rows: [
        { amount: -5_000, balance: 85_000 },
        { amount: -10_000, balance: 90_000 },
      ],
    });
    expect(page(2)).toMatchObject({ rows: [{ balance: 100_000 }] });
  });

  it("opens a foreign account at its rate and asks for a rate at every line", () => {
    const books = openTreasury();
    const dollars = books.save("treasury.account", {
      name: "Dolar",
      kind: "bank",
      currency: "USD",
      opening_balance: 10_000,
      opening_rate: 41_000_000,
    });
    const line = { account: dollars.id, amount: 1_000 };
    expect(
      books.refused("treasury.quickExpense", {
        ...line,
        category: books.rent.id,
      })
    ).toMatchObject({ code: "INVALID", fields: [{ field: "rate" }] });
    books.spend(1_000, { account: dollars.id, rate: 42_000_000 });
    expect(books.balance(dollars.id)).toBe(9_000);
    expect(
      books.list("treasury.movement", { filters: { account: [dollars.id] } })
    ).toMatchObject([{ currency: "USD", rate: 42_000_000, money_out: 1_000 }]);
  });

  it("keeps a bank's money going out though it knows of none, never a till's", () => {
    const books = openTreasury();
    books.spend(5_000, { account: books.bank.id });
    expect(books.balance(books.bank.id)).toBe(-5_000);
    expect(
      books.refused("treasury.quickExpense", {
        account: books.till.id,
        category: books.rent.id,
        amount: 100_001,
      })
    ).toMatchObject({ code: "BLOCKED" });
    expect(
      books.refused("treasury.account:save", {
        name: "Eksi kasa",
        kind: "cash",
        allow_negative: true,
      })
    ).toMatchObject({ fields: [{ field: "allow_negative" }] });
  });

  it("stops offering an account that is emptied, and takes nothing more on it", () => {
    const books = openTreasury();
    const { id, version } = books.bank;
    books.call("treasury.account:remove", { id, version });
    expect(
      books.list("treasury.account", { filters: { active: true } })
    ).toHaveLength(1);
    const line = { category: books.rent.id, amount: 100 };
    expect(
      books.refused("treasury.quickExpense", { ...line, account: id })
    ).toMatchObject({ code: "WRONG_STATUS" });
    expect(
      books.refused("treasury.quickExpense", { ...line, account: "yok" })
    ).toMatchObject({ code: "NOT_FOUND" });
  });

  it("finds an account in the search and says what stands where", () => {
    const books = openTreasury();
    expect(books.call("shell.search", { text: "ziraat" })).toMatchObject([
      { kind: "money_account", id: books.bank.id, subtitle: "Banka" },
    ]);
    // What is owed on a card is not money held.
    books.save("treasury.account", {
      name: "Kart",
      kind: "credit_card",
      opening_balance: 7_000,
    });
    expect(books.call("treasury.overview")).toEqual({
      totals: [{ currency: "TRY", balance: 100_000 }],
      openTills: 0,
    });
    expect(books.call("dashboard.today")).toMatchObject({ money: 100_000 });
  });
});

describe("the kinds of income and expense", () => {
  it("stand under one another, keep their side and come back when added again", () => {
    const books = openTreasury();
    const office = books.save("treasury.category", {
      name: "Ofis",
      parent: books.rent.id,
      accounting_code: "770.01",
    });
    expect(office).toMatchObject({ path: "Kira / Ofis" });
    expect(
      books.refused("treasury.category:save", {
        id: office.id,
        version: office.version,
        kind: "income",
      })
    ).toMatchObject({ fields: [{ field: "kind" }] });
    const renamed = books.save("treasury.category", { name: "Büro" }, office);
    expect(renamed).toMatchObject({ accounting_code: "770.01" });
    books.call("treasury.category:remove", {
      id: renamed.id,
      version: renamed.version,
    });
    expect(
      books.list("treasury.category", { filters: { kind: ["expense"] } })
    ).toHaveLength(1);
    expect(
      books.save("treasury.category", { name: "büro", parent: books.rent.id })
        .id
    ).toBe(office.id);
    expect(books.list("treasury.category", { search: "büro" })).toHaveLength(1);
  });
});

describe("income and expense", () => {
  it("writes what was spent on what, with the VAT inside it, and lists it", () => {
    const books = openTreasury();
    const { id } = books.spend(12_000, {
      vat_rate: 2_000,
      document_ref: "F-12",
      description: "Aralık kirası",
      party_name: "Ev sahibi",
    });
    books.save("treasury.movement", {
      account: books.bank.id,
      date: "2026-12-20",
      kind: "income",
      category: books.interest.id,
      amount: 4_000,
      description: " ",
    });
    expect(books.balance(books.till.id)).toBe(88_000);
    expect(books.list("treasury.movement")).toMatchObject([
      {
        id,
        category_name: "Kira",
        account_name: "Merkez kasa",
        kind_name: "Gider",
        money_out: 12_000,
        money_in: null,
        vat_rate: 2_000,
      },
      { category_name: "Faiz geliri", money_in: 4_000, description: null },
    ]);
    const of = (filters: object) =>
      books.list("treasury.movement", { filters }).length;
    expect(of({ category: [books.rent.id] })).toBe(1);
    expect(of({ account: [books.bank.id] })).toBe(1);
    expect(of({ date: { from: TODAY, to: TODAY } })).toBe(1);
    expect(books.call("treasury.movement.view", { id })).toMatchObject({
      categoryName: "Kira",
      kindName: "Gider",
      vatAmount: 2_000,
    });
    expect(books.report("treasury.income-expense")).toMatchObject([
      { month: "12.2026", category: "Faiz geliri", income: 4_000, net: 4_000 },
      { month: "12.2026", category: "Kira", expense: 12_000, net: -12_000 },
    ]);
  });

  it("asks for a kind of the same side", () => {
    const books = openTreasury();
    for (const [kind, category, message] of [
      ["expense", books.interest.id, "Bir gider türü seçin."],
      ["income", books.rent.id, "Bir gelir türü seçin."],
    ])
      expect(
        books.refused("treasury.quickExpense", {
          account: books.till.id,
          amount: 100,
          kind,
          category,
        })
      ).toMatchObject({ fields: [{ field: "category", message }] });
  });

  it("keeps an expense taken back later on its day, and takes it off on that one", () => {
    const books = openTreasury();
    const { id } = books.spend(12_000, { vat_rate: 2_000 });
    books.later(1);
    books.call("treasury.movement:remove", { id, version: 1 });
    const on = (report: string, day: string) =>
      books.report(report, { filters: { period: { from: day, to: day } } });
    const next = "2026-12-23";
    expect(on("treasury.income-expense", TODAY)).toMatchObject([
      { category: "Kira", expense: 12_000, net: -12_000 },
    ]);
    expect(on("treasury.income-expense", next)).toMatchObject([
      { category: "Kira", income: 0, expense: -12_000, net: 12_000 },
    ]);
    expect(on("treasury.movements", next)).toMatchObject([
      { kind_name: "Gider", money_in: 12_000, money_out: 0 },
    ]);
    expect(on("billing.vat", TODAY)).toMatchObject([
      { base: 10_000, vat: 2_000 },
    ]);
    expect(on("billing.vat", next)).toMatchObject([
      { base: -10_000, vat: -2_000, net_vat: -2_000 },
    ]);
    expect(on("dashboard.daily", TODAY)).toMatchObject([{ spent: 12_000 }]);
    expect(on("dashboard.daily", next)).toMatchObject([
      { spent: -12_000, till: 100_000 },
    ]);
  });

  it("shows nothing of an expense taken back on its own day", () => {
    const books = openTreasury();
    const { id } = books.spend(12_000, { vat_rate: 2_000 });
    books.call("treasury.movement:remove", { id, version: 1 });
    expect(books.report("treasury.income-expense")).toEqual([]);
    expect(books.report("billing.vat")).toEqual([]);
    expect(
      books
        .report("treasury.movements")
        .filter(({ kind_name: kind }) => kind === "Gider")
    ).toEqual([]);
  });

  it("never changes a line: it is taken back and written again", () => {
    const books = openTreasury();
    const { id } = books.spend(12_000);
    expect(
      books.refused("treasury.movement:save", { id, version: 1, amount: 5 })
    ).toMatchObject({ code: "WRONG_STATUS" });
    books.call("treasury.movement:remove", { id, version: 1 });
    expect(books.balance(books.till.id)).toBe(100_000);
    expect(books.list("treasury.movement")).toEqual([]);
    expect(books.refused("treasury.movement.takeBack", { id })).toMatchObject({
      code: "WRONG_STATUS",
    });
    expect(
      books.refused("treasury.movement.view", { id: "yok" })
    ).toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("money between two accounts", () => {
  it("leaves the one and reaches the other, in either currency", () => {
    const books = openTreasury();
    const move = { from: books.till.id, to: books.bank.id, amount: 25_000 };
    const { id } = books.call<{ id: string }>("treasury.transfer", {
      ...move,
      description: "Bankaya",
    });
    expect(books.call("treasury.movement.view", { id })).toMatchObject({
      categoryName: null,
      kindName: "Virman",
    });
    // Neither income nor expense: it is not in their list.
    expect(
      books.refused("treasury.movement:remove", { id, version: 1 })
    ).toMatchObject({ code: "NOT_FOUND" });
    expect(books.balance(books.till.id)).toBe(75_000);
    expect(books.balance(books.bank.id)).toBe(25_000);
    expect(
      books.refused("treasury.transfer", { ...move, to: books.till.id })
    ).toMatchObject({ fields: [{ field: "toAccountId" }] });
    const [dollars, euros] = ["USD", "EUR"].map((currency) =>
      books.save("treasury.account", { name: currency, kind: "bank", currency })
    );
    books.call("treasury.transfer", {
      from: books.bank.id,
      to: dollars?.id,
      amount: 4_200,
      to_amount: 100,
    });
    books.call("treasury.transfer", {
      from: dollars?.id,
      to: euros?.id,
      amount: 100,
      to_amount: 90,
      from_rate: 42_000_000,
      to_rate: 46_666_666,
    });
    expect(books.balance(euros?.id as string)).toBe(90);
    // A transfer neither earns nor spends.
    expect(books.report("treasury.income-expense")).toEqual([]);
    expect(books.report("treasury.movements")).toHaveLength(7);
  });
});

type Day = {
  tills: {
    accountId: string;
    summary: { session: { id: string }; expected: number } | null;
    handoverTo: { id: string }[];
  }[];
};

describe("the day end", () => {
  it("counts the till by its notes, writes the gap and keeps the report", () => {
    const books = openTreasury();
    const read = () => books.call<Day>("treasury.session.read").tills[0];
    expect(read()).toMatchObject({ summary: null });
    books.call("treasury.session.open", { accounts: [books.till.id] });
    books.spend(20_000);
    expect(read()).toMatchObject({
      summary: { expected: 80_000 },
      handoverTo: [{ id: books.bank.id }],
    });
    const session = read()?.summary?.session.id as string;
    const count = {
      session,
      counted: 79_000,
      breakdown: [{ value: 1_000, count: 79 }],
    };
    expect(
      books.refused("treasury.session.close", { counts: [count] })
    ).not.toBeNull();
    expect(
      books.call("treasury.session.close", {
        counts: [
          { ...count, note: "Eksik para üstü", handover: books.bank.id },
        ],
      })
    ).toEqual([{ id: session, difference: -1_000 }]);
    expect(books.balance(books.till.id)).toBe(0);
    expect(books.balance(books.bank.id)).toBe(79_000);
    expect(books.call("treasury.session.list", {})).toMatchObject({
      total: 1,
      rows: [{ name: "Merkez kasa", difference: -1_000, currency: "TRY" }],
    });
    expect(books.report("treasury.day-ends")).toMatchObject([
      { counted: 79_000, short: 1_000, over: null, note: "Eksik para üstü" },
    ]);
    const { html } = books.call<{ html: string }>("outputs.render", {
      output: "cash-close",
      record: session,
    });
    expect(html).toContain("Merkez kasa");
    // An open day prints what stands now, under the day it was opened.
    books.call("treasury.session.open", { accounts: [books.till.id] });
    const open = {
      output: "cash-close",
      record: read()?.summary?.session.id as string,
    };
    const paper = () =>
      books.call<{ html: string }>("outputs.render", open).html;
    const empty = paper();
    books.call("billing.collect", {
      account: books.account("Ada").id,
      amount: 12_345,
      method: "cash",
      place: books.till.id,
      accept: ["over_debt"],
    });
    expect(empty).not.toContain("123,45");
    expect(paper()).toContain("123,45");
  });

  it("finds a day closed long ago however many came after it", () => {
    const books = openTreasury();
    const open = (): string => {
      books.call("treasury.session.open", { accounts: [books.till.id] });
      return (
        books.call<Day>("treasury.session.read").tills[0]?.summary?.session
          .id ?? ""
      );
    };
    const days = 505;
    for (let day = 0; day < days; day += 1) {
      books.call("treasury.session.close", {
        counts: [{ session: open(), counted: 100_000, note: "" }],
      });
      books.later(1);
    }
    open();
    const found = (input: object) =>
      books.call<{ rows: { closingDate: string }[]; total: number }>(
        "treasury.session.list",
        input
      );
    // The day still open is no closed day.
    expect(found({})).toMatchObject({ total: days });
    expect(found({}).rows).toHaveLength(50);
    expect(found({ offset: days - 1 }).rows).toMatchObject([
      { closingDate: TODAY },
    ]);
    expect(found({ search: "22.12.2026 merkez" })).toMatchObject({
      total: 1,
      rows: [{ closingDate: TODAY }],
    });
    expect(found({ search: "ziraat" })).toMatchObject({ total: 0, rows: [] });
  });

  it("says what is missing and what is over in words, never as negative money", () => {
    const books = openTreasury();
    const close = (gap: number, note: string): string => {
      books.call("treasury.session.open", { accounts: [books.till.id] });
      const { tills } = books.call<Day>("treasury.session.read");
      const { expected, session } = tills[0]?.summary as NonNullable<
        Day["tills"][number]["summary"]
      >;
      books.call("treasury.session.close", {
        counts: [{ session: session.id, counted: expected + gap, note }],
      });
      books.later(1);
      return books.call<{ html: string }>("outputs.render", {
        output: "cash-close",
        record: session.id,
      }).html;
    };
    const papers = [
      close(-100, "Bozuk para"),
      close(250, "Bahşiş"),
      close(0, ""),
    ];
    expect(books.report("treasury.day-ends")).toMatchObject([
      { short: null, over: null },
      { short: null, over: 250 },
      { short: 100, over: null },
    ]);
    expect(papers[0]).toContain("Eksik 1,00 TL");
    expect(papers[1]).toContain("Fazla 2,50 TL");
    expect(papers[2]).toContain("Fark yok");
    for (const paper of papers)
      expect(paper).not.toMatch(/[-−]\d[\d.]*,\d{2} TL/u);
  });

  it("counts two tills of one currency each by itself: a gap in one never hides the other's", () => {
    const books = openTreasury();
    const second = books.save("treasury.account", {
      name: "Şube kasası",
      kind: "cash",
      opening_balance: 50_000,
    });
    books.call("treasury.session.open", {
      accounts: [books.till.id, second.id],
    });
    const { tills } = books.call<Day>("treasury.session.read");
    expect(
      tills.map(({ accountId, handoverTo, summary }) => [
        accountId,
        summary?.expected,
        handoverTo.map(({ id }) => id).includes(accountId),
      ])
    ).toEqual([
      [books.till.id, 100_000, false],
      [second.id, 50_000, false],
    ]);
    const gaps = [-100, 100];
    const closed = books.call<{ id: string; difference: number }[]>(
      "treasury.session.close",
      {
        counts: tills.map(({ summary }, at) => ({
          session: summary?.session.id,
          counted: (summary?.expected ?? 0) + (gaps[at] as number),
          note: "Bozuk para karıştı",
        })),
      }
    );
    expect(closed.map(({ difference }) => difference)).toEqual(gaps);
    const { rows } = books.call<{ rows: object[] }>(
      "treasury.session.list",
      {}
    );
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Merkez kasa", difference: -100 }),
        expect.objectContaining({ name: "Şube kasası", difference: 100 }),
      ])
    );
    const report = books.report("treasury.day-ends");
    expect(report).toHaveLength(2);
    expect(report).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          account_name: "Merkez kasa",
          short: 100,
          over: null,
        }),
        expect.objectContaining({
          account_name: "Şube kasası",
          short: null,
          over: 100,
        }),
      ])
    );
    const { html } = books.call<{ html: string }>("outputs.merge", {
      items: closed.map(({ id }) => ({ output: "cash-close", record: id })),
    });
    expect(html).toContain("Eksik 1,00 TL");
    expect(html).toContain("Fazla 1,00 TL");
    expect(html).not.toContain("Fark yok");
  });

  it.each([
    ["the first to the second", 0, 1],
    ["the second to the first", 1, 0],
  ] as const)(
    "hands one till's money to the other closed with it, without a gap in either: %s",
    (_name, giver, taker) => {
      const books = openTreasury();
      const second = books.save("treasury.account", {
        name: "Şube kasası",
        kind: "cash",
        opening_balance: 50_000,
      });
      books.call("treasury.session.open", {
        accounts: [books.till.id, second.id],
      });
      const { tills } = books.call<Day>("treasury.session.read");
      const closed = books.call<{ difference: number }[]>(
        "treasury.session.close",
        {
          counts: tills.map(({ summary }, at) => ({
            session: summary?.session.id,
            counted: summary?.expected,
            handover: at === giver ? tills[taker]?.accountId : null,
          })),
        }
      );
      expect(closed.map(({ difference }) => difference)).toEqual([0, 0]);
      expect(books.balance(tills[giver]?.accountId as string)).toBe(0);
      expect(books.balance(tills[taker]?.accountId as string)).toBe(150_000);
    }
  );

  it("corrects an expense of a closed day today, under its own kind", () => {
    const books = openTreasury();
    const { id } = books.spend(20_000);
    const { tills } = books.call<Day>("treasury.session.read");
    books.call("treasury.session.close", {
      counts: [{ session: tills[0]?.summary?.session.id, counted: 80_000 }],
    });
    books.later(1);
    books.call("treasury.movement.takeBack", {
      id,
      reason: "Yanlış yazıldı",
      account: books.bank.id,
    });
    expect(books.balance(books.bank.id)).toBe(20_000);
    expect(
      books.report("treasury.income-expense", {
        grouping: "category",
      })
    ).toMatchObject([{ category: "Kira", expense: 0, net: 0 }]);
  });
});

describe("money given back from another till", () => {
  const openCollected = () => {
    const books = openTreasury();
    const { id } = books.call<{ id: string }>("billing.collect", {
      account: books.account("Ada").id,
      amount: 150_000,
      method: "wire_transfer",
      place: books.bank.id,
      date: TODAY,
      accept: ["over_debt"],
    });
    return { ...books, id };
  };

  it("asks when that till holds less, and gives it once told so", () => {
    const books = openCollected();
    const input = { id: books.id, account: books.till.id };
    expect(books.refused("treasury.movement.takeBack", input)).toMatchObject({
      code: "BLOCKED",
      message: expect.stringContaining("Merkez kasa") as string,
      details: { accept: "insufficient_balance" },
    });
    // Asked, nothing of it was written.
    expect(books.balance(books.till.id)).toBe(100_000);
    expect(books.balance(books.bank.id)).toBe(150_000);
    books.call("treasury.movement.takeBack", {
      ...input,
      accept: ["insufficient_balance"],
    });
    expect(books.balance(books.till.id)).toBe(-50_000);
    expect(books.balance(books.bank.id)).toBe(150_000);
  });

  it("asks nothing of a mistake, whatever is left where it was written", () => {
    const books = openCollected();
    books.call("treasury.transfer", {
      from: books.bank.id,
      to: books.till.id,
      amount: 100_000,
      date: TODAY,
    });
    books.call("treasury.movement.takeBack", { id: books.id });
    expect(books.balance(books.bank.id)).toBe(-100_000);
  });
});

describe("tills and banks from a file", () => {
  const request = {
    fileName: "kasalar.xlsx",
    rows: [["Çarşı kasası", "Kasa", 750]],
    mapping: { name: 0, kind: 1, opening_balance: 2 },
  };
  const bring = (books: ReturnType<typeof openBooks>) =>
    books.call<{ batchId: string; report: { createCount: number } }>(
      "treasury.account:import-commit",
      request
    );
  const takeBack = (books: ReturnType<typeof openBooks>, batch: string) =>
    books.answer<{ done: number; skipped: unknown[] }>(
      "treasury.account:import-undo",
      batch
    );
  const named = (books: ReturnType<typeof openBooks>) =>
    books
      .list("treasury.account")
      .filter(({ name }) => String(name) === "Çarşı kasası");

  it("are taken back whole, and the same file comes in again", () => {
    const books = openBooks();
    takeBack(books, bring(books).batchId);
    expect(named(books)).toEqual([]);
    expect(bring(books)).toMatchObject({ report: { createCount: 1 } });
    expect(named(books)).toMatchObject([{ balance: 75_000 }]);
  });

  it("are in use when the file leaves the yes or no columns empty", () => {
    const books = openBooks();
    const importing = (name: string, kind: string) =>
      books.call("treasury.account:import-commit", {
        fileName: "kasalar.xlsx",
        rows: [[name, kind, "", ""]],
        mapping: { name: 0, kind: 1, is_active: 2, allow_negative: 3 },
      });
    importing("Çarşı kasası", "Kasa");
    importing("Çarşı bankası", "Banka");
    const accounts = books.list("treasury.account");
    expect(accounts.find(({ name }) => name === "Çarşı kasası")).toMatchObject({
      is_active: true,
      allow_negative: false,
    });
    // The program sees only what is written into it: a bank may hold more than it knows.
    expect(accounts.find(({ name }) => name === "Çarşı bankası")).toMatchObject(
      { is_active: true, allow_negative: true }
    );
  });

  it("stay when a record that repeats pays from them", () => {
    const books = openBooks();
    const { batchId } = bring(books);
    const [till] = named(books);
    books.save("schedules.recurring", {
      name: "Kira",
      kind: "expense",
      category: books.save("treasury.category", { name: "Kira" }).id,
      amount: 30_000,
      frequency: "monthly",
      start: "2027-01-05",
      place: till?.id,
    });
    expect(takeBack(books, batchId)).toMatchObject({ done: 0 });
    expect(named(books)).toHaveLength(1);
  });
});
