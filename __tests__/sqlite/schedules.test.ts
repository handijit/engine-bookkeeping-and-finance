import { describe, expect, test } from "vitest";

import { openBooks } from "../support/books";

const TODAY = "2026-12-22";
type Due = {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly direction: string;
  readonly reference: string;
  readonly due_date: string;
  readonly original_date: string;
  readonly open_amount: number;
  readonly state: string;
  readonly days_late: number;
};
type Id = { readonly id: string };
type Rule = {
  readonly version: number | null;
  readonly latePct: number;
  readonly earlyPct: number;
};

/** Books with a till, a bank, a rent category and the short ways of a due day. */
const openSchedules = () => {
  const books = openBooks();
  const { call, save } = books;
  const till = save("treasury.account", {
    name: "Merkez kasa",
    kind: "cash",
    opening_balance: 1_000_000,
  });
  const rent = save("treasury.category", { name: "Dükkân kirası" });
  /** An issued invoice of `amount` kuruş with no VAT asked: 20% is in it. */
  const invoice = (account: Id, price: number, input: object = {}): string => {
    const draft = call<{ id: string }>("billing.document.write", {
      type: "sales_invoice",
      date: TODAY,
      dueDate: TODAY,
      accountId: account.id,
      lines: [
        {
          description: "Hizmet",
          quantity: 10_000,
          unitCode: "C62",
          unitPrice: price * 100,
          vatRate: 2_000,
        },
      ],
      ...input,
    });
    call("billing.invoice.issue", draft);
    return draft.id;
  };
  return {
    ...books,
    till,
    rent,
    invoice,
    dues: (query: object = {}): Due[] =>
      books.list("schedules.due", query) as unknown as Due[],
    rule: (values: object): Rule =>
      call("schedules.rule.save", {
        version: call<Rule>("schedules.rule.get", {}).version,
        earlyPct: 0,
        earlyMinDays: 0,
        latePct: 0,
        graceDays: 0,
        ...values,
      }),
    repeat: (values: object) =>
      save("schedules.recurring", {
        name: "Kira",
        kind: "payment",
        category: rent.id,
        amount: 50_000,
        frequency: "monthly",
        start: TODAY,
        ...values,
      }),
    run: (id: string | null = null) =>
      call<{ written: number; refused: { message: string }[] }>(
        "schedules.recurring.run",
        { id }
      ),
  };
};

describe("what falls due", () => {
  test("the open debts of both sides, and nothing that settles", () => {
    const books = openSchedules();
    const { call, dues, invoice } = books;
    const ada = books.account("Ada", { opening_balance: 10_000 });
    const ova = books.account("Ova", { kind: "supplier" });
    const sold = invoice(ada, 100_000, { dueDate: "2026-12-25" });
    invoice(ova, 20_000, {
      type: "purchase_invoice",
      externalRef: "OVA-7",
      dueDate: "2026-12-30",
    });
    // An advance, and a discount written for a customer, are owed on no day.
    books.entry(books.account("Can"), 5_000, { side: "credit" });
    call("billing.collect", {
      account: books.account("Demir").id,
      amount: 1_000,
      accept: ["over_debt"],
    });
    expect(
      dues().map(
        ({ direction, due_date: due, kind, name, open_amount, state }) => [
          due,
          name,
          direction,
          kind,
          open_amount,
          state,
        ]
      )
    ).toEqual([
      [TODAY, "Ada", "receivable", "opening", 10_000, "today"],
      ["2026-12-25", "Ada", "receivable", "invoice", 120_000, "waiting"],
      ["2026-12-30", "Ova", "payable", "invoice", 24_000, "waiting"],
    ]);
    expect(dues({ search: "ova-7" })[0]).toMatchObject({ reference: "OVA-7" });
    expect(
      dues({
        sort: { field: "name", direction: "desc" },
        filters: { state: ["today", "waiting"], direction: ["receivable"] },
      })
    ).toHaveLength(2);
    expect(
      dues({ filters: { date: { from: "2026-12-26", to: null } } })
    ).toHaveLength(1);
    call("billing.collect", {
      account: ada.id,
      amount: 120_000,
      document: sold,
    });
    expect(dues({ filters: { account: [ada.id] } })).toHaveLength(1);
    expect(
      call("schedules.due.days", { from: TODAY, to: "2026-12-31" })
    ).toEqual([
      { day: TODAY, count: 1, receivable: 10_000, payable: 0 },
      { day: "2026-12-30", count: 1, receivable: 0, payable: 24_000 },
    ]);
    books.later(4);
    expect(call("dashboard.today", {})).toMatchObject({
      dues: {
        receivable: { overdue: 10_000, today: 0, week: 0 },
        payable: { overdue: 0, today: 0, week: 24_000 },
      },
    });
  });

  test("a line of Vadeler is changed where it comes from", () => {
    const books = openSchedules();
    books.invoice(books.account("Ada"), 1_000);
    const [due] = books.dues() as [Due];
    expect(
      books.refused("schedules.due:remove", { id: due.id, version: 1 })
    ).toMatchObject({ code: "WRONG_STATUS" });
  });

  test("a day is postponed with its reason on both sides, and undone", () => {
    const books = openSchedules();
    const { call, dues, invoice, refused } = books;
    const ada = books.account("Ada");
    const ova = books.account("Ova", { kind: "supplier" });
    invoice(ada, 1_000);
    const bought = invoice(ova, 2_000, {
      type: "purchase_invoice",
      externalRef: "OVA-7",
    });
    const [first, second] = dues({
      sort: { field: "name", direction: "asc" },
    }) as [Due, Due];
    const later = { dueDate: "2027-01-10", reason: "Hakediş bekleniyor" };
    expect(
      refused("schedules.postpone", { ...later, id: first.id, dueDate: TODAY })
    ).toMatchObject({ fields: [{ field: "dueDate" }] });
    expect(
      refused("schedules.postpone", { ...later, id: "yok" })
    ).toMatchObject({ code: "NOT_FOUND" });
    call("schedules.postpone", { ...later, id: first.id });
    // Why is written by who wants to.
    call("schedules.postpone", { dueDate: later.dueDate, id: second.id });
    expect(
      books
        .read<{ reason: string }>(
          "SELECT reason FROM billingschedule_due_override ORDER BY reason"
        )
        .map(({ reason }) => reason)
    ).toEqual(["Hakediş bekleniyor", "Neden yazılmadı"]);
    books.later(5);
    expect(dues().map(({ state }) => state)).toEqual(["waiting", "waiting"]);
    expect(dues()[0]).toMatchObject({
      due_date: "2027-01-10",
      original_date: TODAY,
    });
    // The cari, its document and the report of the creditors say the same day.
    expect(books.state(ada)).toMatchObject({ dueDate: "2027-01-10" });
    expect(call("billing.document.view", { id: bought })).toMatchObject({
      state: "open",
      dueDate: "2027-01-10",
    });
    expect(
      call("dashboard.report.page", {
        id: "party.creditors",
        request: {},
      })
    ).toMatchObject({
      rows: [{ values: { due: "2027-01-10", not_due: 2_400 } }],
    });
    call("core.undo", {});
    expect(call("billing.document.view", { id: bought })).toMatchObject({
      state: "overdue",
      dueDate: TODAY,
    });
  });

  test("a reason too short to stand alone is said to be one", () => {
    const { account, call, dues, invoice, read } = openSchedules();
    invoice(account("Ada"), 1_000);
    call("schedules.postpone", {
      id: dues()[0]?.id,
      dueDate: "2027-01-10",
      reason: "ok",
    });
    expect(read("SELECT reason FROM billingschedule_due_override")).toEqual([
      { reason: "Neden: ok" },
    ]);
  });

  test("R04 lists what is late and what comes", () => {
    const books = openSchedules();
    books.invoice(books.account("Ada"), 1_000);
    books.later(3);
    const page = (filters: object) =>
      books.call<{ rows: { values: object }[] }>("dashboard.report.page", {
        id: "schedules.dues",
        request: { filters },
      }).rows;
    expect(page({ late: true }).map(({ values }) => values)).toMatchObject([
      {
        name: "Ada",
        direction_name: "Tahsil edilecek",
        kind_name: "Fatura",
        open_amount: 1_200,
        days_late: 3,
      },
    ]);
    expect(page({ direction: "payable" })).toEqual([]);
  });
});

describe("the records that repeat", () => {
  test("a planned payment waits, is paid, and waits again when taken back", () => {
    const books = openSchedules();
    const { call, dues, refused, repeat, run, till } = books;
    const rent = repeat({ note: "Ocak'ta zam" });
    expect(rent).toMatchObject({ state: "stuck", next_on: TODAY });
    expect(run()).toEqual({ written: 1, refused: [] });
    expect(run()).toEqual({ written: 0, refused: [] });
    const [due] = dues() as [Due];
    expect(due).toMatchObject({
      name: "Kira",
      kind: "planned",
      direction: "payable",
      open_amount: 50_000,
    });
    const paid = call<Id>("schedules.planned.pay", {
      id: due.id,
      place: till.id,
    });
    expect(dues()).toEqual([]);
    expect(
      refused("schedules.planned.pay", { id: due.id, place: till.id })
    ).toMatchObject({ code: "NOT_FOUND" });
    call("treasury.movement.takeBack", { id: paid.id });
    expect(dues()).toHaveLength(1);
    call("schedules.postpone", {
      id: due.id,
      dueDate: "2026-12-28",
      reason: "Ev sahibi kabul etti",
    });
    expect(dues()[0]).toMatchObject({
      due_date: "2026-12-28",
      original_date: TODAY,
    });
    call("schedules.planned.pay", {
      id: due.id,
      place: till.id,
      amount: 45_000,
      date: TODAY,
    });
    expect(dues()).toEqual([]);
  });

  test("one that will not be paid is dropped for good", () => {
    const books = openSchedules();
    const { call, dues, refused, repeat, run } = books;
    repeat({});
    run();
    books.later(31);
    run();
    const [first] = dues() as [Due];
    call("schedules.planned.skip", { id: first.id });
    expect(run()).toEqual({ written: 0, refused: [] });
    expect(dues().map(({ due_date: day }) => day)).toEqual(["2027-01-22"]);
    books.entry(books.account("Ada"), 100);
    const debt = dues({ filters: { direction: ["receivable"] } })[0] as Due;
    expect(refused("schedules.planned.skip", { id: debt.id })).toMatchObject({
      code: "INVALID",
    });
  });

  test("an expense is written, an invoice is drafted; one refused does not stop the others", () => {
    const books = openSchedules();
    const { call, list, repeat, run, till } = books;
    const ada = books.account("Ada", { due_rule: "days", due_value: 10 });
    const care = { kind: "invoice", account: ada.id, category: null };
    repeat({ name: "Bakım", ...care });
    repeat({ name: "Danışmanlık", ...care, vat_rate: 1_000 });
    repeat({ name: "Su", kind: "expense", place: till.id, vat_rate: 100 });
    const big = repeat({
      name: "Vergi",
      kind: "expense",
      place: till.id,
      amount: 9_000_000,
    });
    const { refused, written } = run();
    expect(written).toBe(3);
    expect(refused).toEqual([
      expect.objectContaining({ id: big.id, name: "Vergi" }),
    ]);
    // By itself it waits; asked for by hand, it asks, and is written on a yes.
    const byHand = { id: big.id };
    expect(books.refused("schedules.recurring.run", byHand)).toMatchObject({
      message: expect.stringContaining("eksiye düşer"),
      details: { accept: "insufficient_balance" },
    });
    expect(list("treasury.movement")[0]).toMatchObject({
      description: "Su",
      money_out: 50_000,
    });
    expect(
      call("schedules.recurring.run", {
        ...byHand,
        accept: ["insufficient_balance"],
      })
    ).toMatchObject({ written: 1, refused: [] });
    expect(
      list("billing.document", { filters: { state: ["draft"] } })
        .map(({ due_date: due, payable }) => [due, payable])
        .sort()
    ).toEqual([
      ["2027-01-01", 55_000],
      ["2027-01-01", 60_000],
    ]);
    expect(call("billing.document.start", { type: "proforma" })).toBeTruthy();
  });

  test("its list, its changes, its pause and its end", () => {
    const books = openSchedules();
    const { list, refused, rent, repeat, run, save, till } = books;
    const base = {
      name: "Kira",
      kind: "payment",
      category: rent.id,
      amount: 100,
      frequency: "monthly",
      start: TODAY,
    };
    expect(
      refused("schedules.recurring:save", { ...base, end: "2026-12-01" })
    ).toMatchObject({ fields: [{ field: "end" }] });
    const euro = save("treasury.account", {
      name: "Euro",
      kind: "bank",
      currency: "EUR",
    });
    expect(
      refused("schedules.recurring:save", {
        ...base,
        kind: "expense",
        place: euro.id,
      })
    ).toMatchObject({ fields: [{ field: "place" }] });
    // Entered in the middle of its year: the quarters before today are not written.
    const old = repeat({ frequency: "quarterly", start: "2026-02-10" });
    expect(old).toMatchObject({
      next_on: "2027-02-10",
      frequency: "quarterly",
    });
    const short = repeat({
      name: "Kurs",
      frequency: "weekly",
      end: "2026-12-29",
    });
    expect(short).toMatchObject({ end: "2026-12-29" });
    books.later(14);
    expect(run().written).toBe(2);
    const states = (filters: object = {}) =>
      list("schedules.recurring", { filters }).map(({ state }) => state);
    expect(states()).toEqual(["active", "ended"]);
    const paused = save("schedules.recurring", { is_active: false }, old);
    expect(states({ state: ["paused"], kind: ["payment"] })).toEqual([
      "paused",
    ]);
    books.later(60);
    expect(run().written).toBe(0);
    const going = save("schedules.recurring", { is_active: true }, paused);
    expect(going).toMatchObject({ next_on: "2027-05-10" });
    save("schedules.recurring", { name: "Depo kirası" }, going);
    expect(list("schedules.recurring", { search: "depo" })).toHaveLength(1);
    const [row] = list("schedules.recurring", { search: "kurs" });
    books.call("schedules.recurring:remove", {
      id: row?.id,
      version: row?.version,
    });
    expect(
      refused("schedules.recurring:save", { ...base, id: row?.id, version: 1 })
    ).toMatchObject({ code: "NOT_FOUND" });
    expect(till.id).toBeTruthy();
  });
});

describe("the rule of late and early payment", () => {
  test("a late charge is suggested, drafted once, and may be asked again when given up", () => {
    const books = openSchedules();
    const { call, invoice, refused, rule } = books;
    const ada = books.account("Ada");
    const suggest = () =>
      call<{ total: number; lines: { daysLate: number }[] }>(
        "schedules.lateCharge.suggest",
        { account: ada.id }
      );
    expect(rule({ latePct: 300, graceDays: 0 })).toMatchObject({
      latePct: 300,
    });
    const sold = invoice(ada, 100_000);
    books.entry(ada, 60_000, { description: "Elden", due_date: TODAY });
    expect(
      refused("schedules.lateCharge.draft", { account: ada.id })
    ).toMatchObject({ code: "INVALID" });
    books.later(30);
    // 3% a month on 1.200,00 and on 600,00.
    expect(suggest()).toMatchObject({ total: 3_600 + 1_800 });
    const draft = call<Id>("schedules.lateCharge.draft", { account: ada.id });
    const view = (id: string) =>
      call<{
        document: {
          version: number;
          lines: { description: string; vatRate: number }[];
        };
      }>("billing.document.view", { id }).document;
    expect(view(draft.id)).toMatchObject({
      totals: { subtotal: 5_400, payable: 6_480 },
    });
    expect(view(draft.id).lines[0]?.description).toMatch(
      /^Vade farkı · .+ · 30 gün$/u
    );
    expect(suggest().total).toBe(0);
    call("billing.document:remove", {
      id: draft.id,
      version: view(draft.id).version,
    });
    expect(suggest().total).toBe(5_400);
    const again = call<Id>("schedules.lateCharge.draft", { account: ada.id });
    call("billing.invoice.issue", {
      id: again.id,
      version: view(again.id).version,
    });
    expect(suggest().total).toBe(0);
    call("billing.document.cancel", { id: again.id, reason: "Vazgeçildi" });
    expect(suggest().total).toBe(5_400);
    // A new rate counts from tomorrow: the thirty days behind keep theirs.
    rule({ latePct: 500 });
    expect(rule({ latePct: 600, graceDays: 0 })).toMatchObject({
      latePct: 600,
    });
    expect(suggest().total).toBe(5_400);
    expect(sold).toBeTruthy();
    expect(
      refused("schedules.lateCharge.suggest", { account: "yok" })
    ).toMatchObject({ code: "NOT_FOUND" });
  });

  test("an early payment earns its discount and gives it back with the money", () => {
    const books = openSchedules();
    const { call, invoice, rule, till } = books;
    const ada = books.account("Ada");
    rule({ earlyPct: 1_000, earlyMinDays: 5 });
    const far = { dueDate: "2027-01-30" };
    const [one, two] = [invoice(ada, 100_000, far), invoice(ada, 50_000, far)];
    const near = invoice(ada, 10_000, { dueDate: "2026-12-24" });
    expect(
      call("schedules.discount.preview", { account: ada.id })
    ).toMatchObject([
      { open: 120_000, discount: 12_000, payable: 108_000 },
      { open: 60_000, discount: 6_000, payable: 54_000 },
    ]);
    const open = (id: string) =>
      call<{ openAmount: number }>("billing.document.view", { id }).openAmount;
    const collect = (amount: number, document: string | null) =>
      call<Id>("billing.collect", {
        account: ada.id,
        amount,
        place: till.id,
        document,
        discount: true,
      }).id;
    // The document asked for comes first though the other is older.
    const paid = collect(54_000, two);
    expect([open(one), open(two), open(near)]).toEqual([120_000, 0, 12_000]);
    call("treasury.movement.takeBack", { id: paid });
    expect([open(one), open(two), open(near)]).toEqual([
      120_000, 60_000, 12_000,
    ]);
    expect(books.state(ada)).toMatchObject({ balance: 192_000 });
    // Too little for the discount: it is counted, and earns nothing.
    collect(20_000, one);
    expect(open(one)).toBe(100_000);
    // Without a document: every debt it covers with its discount, the rest to the oldest.
    collect(90_000 + 54_000 + 2_000, null);
    expect([open(one), open(two), open(near)]).toEqual([0, 0, 10_000]);
    expect(
      call("billing.document.cancel", { id: near, money: "kept" })
    ).toMatchObject({ state: "cancelled" });
  });

  test("the rule keeps its rates when only the discount changes, and is not written over", () => {
    const { call, refused, rule } = openSchedules();
    rule({ latePct: 200 });
    rule({ latePct: 200, earlyPct: 1_000 });
    expect(call("schedules.rule.get", {})).toMatchObject({ earlyPct: 1_000 });
    expect(
      refused("schedules.rule.save", {
        version: null,
        earlyPct: 0,
        earlyMinDays: 0,
        latePct: 0,
        graceDays: 0,
      })
    ).toMatchObject({ code: "CONFLICT" });
  });

  test("a discounted document is cancelled with its discount", () => {
    const books = openSchedules();
    const { call, invoice, rule, till } = books;
    const ada = books.account("Ada");
    rule({ earlyPct: 1_000, earlyMinDays: 5 });
    const sold = invoice(ada, 100_000, { dueDate: "2027-01-30" });
    call("billing.collect", {
      account: ada.id,
      amount: 108_000,
      place: till.id,
      document: sold,
      discount: true,
    });
    expect(books.state(ada)).toMatchObject({ balance: 0 });
    call("billing.document.cancel", { id: sold, money: "kept" });
    // Only the money taken stays: the discount went with what it was on.
    expect(books.state(ada)).toMatchObject({ balance: -108_000 });
  });

  /** An invoice of ten pieces, 1.000,00 in all, paid early with 2 % off: 980,00. */
  const paidEarly = (currency = "TRY") => {
    const books = openSchedules();
    const { call, save } = books;
    const till =
      currency === "TRY"
        ? books.till
        : save("treasury.account", { name: "Euro", kind: "cash", currency });
    const rate = currency === "TRY" ? {} : { currency, rate: 40_000_000 };
    const ada = books.account("Ada", { currency });
    books.rule({ earlyPct: 200, earlyMinDays: 5 });
    const lines = [
      {
        description: "Defter",
        quantity: 100_000,
        unitPrice: 1_000_000,
        unitCode: "C62",
        vatRate: 2_000,
      },
    ];
    const sold = books.invoice(ada, 0, {
      ...rate,
      dueDate: "2027-01-30",
      pricesIncludeVat: true,
      lines,
    });
    const pay = (amount: number) =>
      call<Id>("billing.collect", {
        account: ada.id,
        amount,
        place: till.id,
        document: sold,
        discount: true,
        ...(currency === "TRY" ? {} : { rate: rate.rate }),
      }).id;
    /** Takes so many pieces back. */
    const giveBack = (pieces: number): string => {
      const { id } = call<Id>("billing.invoice.return", { id: sold });
      const { document } = call<{
        document: { version: number; date: string; lines: object[] };
      }>("billing.document.view", { id });
      const { version } = call<{ version: number }>("billing.document.write", {
        id,
        version: document.version,
        type: "sales_return",
        ...rate,
        date: document.date,
        accountId: ada.id,
        pricesIncludeVat: true,
        lines: document.lines.map((line) => ({
          ...line,
          quantity: pieces * 10_000,
        })),
      });
      call("billing.invoice.issue", { id, version });
      return id;
    };
    return { ...books, ada, sold, pay, giveBack };
  };
  const balanceOf = ({ ada, state }: ReturnType<typeof paidEarly>) =>
    state(ada)["balance"];

  test("goods that come back take their share of the discount with them", () => {
    const whole = paidEarly();
    whole.pay(98_000);
    expect(balanceOf(whole)).toBe(0);
    whole.giveBack(10);
    expect(balanceOf(whole)).toBe(-98_000);

    const half = paidEarly();
    half.pay(98_000);
    const back = half.giveBack(5);
    expect(balanceOf(half)).toBe(-49_000);
    expect(
      JSON.stringify(
        half.call("party.account.statement", { account: half.ada.id })
      )
    ).toContain("erken ödeme iskontosunun iadesi");
    // The return cancelled: its share is given again.
    half.call("billing.document.cancel", { id: back, reason: "Yanlış iade" });
    expect(balanceOf(half)).toBe(0);
  });

  test("returns one after another take all of the discount, to the kuruş", () => {
    const books = paidEarly();
    books.pay(98_000);
    for (const [pieces, balance] of [
      [3, -29_400],
      [3, -58_800],
      [3, -88_200],
      [1, -98_000],
    ] as const) {
      books.giveBack(pieces);
      expect(balanceOf(books)).toBe(balance);
    }
  });

  test("what came back before the payment was never discounted", () => {
    const books = paidEarly();
    books.giveBack(5);
    expect(balanceOf(books)).toBe(50_000);
    books.pay(49_000);
    expect(balanceOf(books)).toBe(0);
    books.giveBack(1);
    expect(balanceOf(books)).toBe(-9_800);
    books.giveBack(4);
    expect(balanceOf(books)).toBe(-49_000);
  });

  test("a return in another currency, and one that names no invoice", () => {
    const books = paidEarly("EUR");
    books.pay(98_000);
    books.giveBack(5);
    expect(balanceOf(books)).toBe(-49_000);
    const lira = paidEarly();
    lira.pay(98_000);
    lira.invoice(lira.ada, 10_000, { type: "sales_return" });
    expect(balanceOf(lira)).toBe(-12_000);
  });

  test("a payment taken back leaves no share of its discount behind", () => {
    const books = paidEarly();
    const paid = books.pay(98_000);
    books.giveBack(5);
    // Another invoice's payment has nothing to do with it.
    const other = books.invoice(books.ada, 50_000, { dueDate: "2027-01-30" });
    const { id } = books.call<Id>("billing.collect", {
      account: books.ada.id,
      amount: 58_800,
      place: books.till.id,
      document: other,
      discount: true,
      accept: ["over_debt"],
    });
    books.call("treasury.movement.takeBack", { id });
    books.call("billing.document.cancel", { id: other, reason: "Yanlış" });
    expect(balanceOf(books)).toBe(-49_000);
    books.call("treasury.movement.takeBack", { id: paid });
    // Half of the invoice is owed, at its full price.
    expect(balanceOf(books)).toBe(50_000);
    books.pay(49_000);
    expect(balanceOf(books)).toBe(0);
  });
});

describe("the lateness letter", () => {
  test("lists the late debts of each cari, several in one print", () => {
    const books = openSchedules();
    const ada = books.account("Ada");
    const can = books.account("Can");
    books.invoice(ada, 100_000);
    books.entry(can, 5_000, { due_date: TODAY });
    const letter = (id: string) =>
      books.answer<{ ok?: boolean; code?: string }>("outputs.render", {
        output: "lateness-letter",
        record: id,
      });
    expect(letter(ada.id)).toMatchObject({ code: "WRONG_STATUS" });
    books.later(31);
    const text = JSON.stringify(letter(ada.id));
    expect(text).toContain("1.200,00");
    expect(text).toContain("Gecikme mektubu");
    const byHand = JSON.stringify(letter(can.id));
    expect(byHand).toContain("Cari hareketi");
    // The day it was written stands on its line.
    expect(byHand).toMatch(/<tr><td>\d\d\.\d\d\.\d{4}<\/td><td>–/u);
  });

  test("says where to pay: the company's bank accounts, offered from the till's", () => {
    const books = openSchedules();
    const iban = "TR330006100519786457841326";
    const key = "company.bank_accounts";
    books.save("treasury.account", {
      name: "Banka",
      kind: "bank",
      bank_name: "Örnek Bank",
      iban,
    });
    const ada = books.account("Ada");
    books.entry(ada, 5_000);
    books.later(31);
    const letter = (): string =>
      books.call<{ html: string }>("outputs.render", {
        output: "lateness-letter",
        record: ada.id,
      }).html;
    expect(letter()).not.toContain("Örnek Bank");
    expect(books.call("core.settings.get", { keys: [key] })).toMatchObject({
      [key]: { suggested: [{ bank: "Örnek Bank", iban }] },
    });
    books.call("core.settings.save", {
      key,
      value: [{ bank: "Örnek Bank", iban, holder: "", isShown: true }],
    });
    expect(letter()).toContain("Örnek Bank");
  });

  // S20 of the engine document.
  test("an old debt, an invoice, a transfer, and one print of three pages", () => {
    const books = openSchedules();
    const { call, invoice, save } = books;
    save("treasury.account", { name: "Birinci banka", kind: "bank" });
    const bank = save("treasury.account", { name: "İkinci", kind: "bank" });
    const ada = books.account("Ada", { opening_balance: 150_000 });
    const sold = invoice(ada, 0, {
      dueDate: "2027-01-21",
      lines: [
        {
          description: "Mal",
          quantity: 10_000,
          unitCode: "C62",
          unitPrice: 20_000_000,
          vatRate: 0,
          exemptionCode: "351",
        },
      ],
    });
    call("billing.collect", {
      account: ada.id,
      amount: 180_000,
      method: "wire_transfer",
      place: bank.id,
    });
    expect(books.state(ada)).toMatchObject({ balance: 170_000 });
    expect(call("billing.document.view", { id: sold })).toMatchObject({
      openAmount: 170_000,
    });
    const others = ["Can", "Demir"].map((name) => {
      const account = books.account(name);
      books.entry(account, 5_000);
      return account;
    });
    books.later(31);
    const { html, title } = call<{ html: string; title: string }>(
      "outputs.merge",
      {
        items: [ada, ...others].map(({ id }) => ({
          output: "lateness-letter",
          record: id,
        })),
      }
    );
    expect(title).toContain("Ada ve 2 belge daha");
    expect(html.split("GECİKEN BORÇLARINIZ")).toHaveLength(4);
    expect(html).toContain("1.700,00");
  });
});

// S06 of the engine document.
test("a program closed for forty days writes each missed day once", () => {
  const books = openSchedules();
  const { list, repeat, run, till } = books;
  const ada = books.account("Ada");
  repeat({ kind: "expense", place: till.id, start: "2027-01-01" });
  repeat({
    name: "Bakım",
    kind: "invoice",
    account: ada.id,
    category: null,
    start: "2026-12-30",
  });
  books.later(50);
  expect(run()).toEqual({ written: 4, refused: [] });
  expect(run()).toEqual({ written: 0, refused: [] });
  expect(list("treasury.movement").map(({ date }) => date)).toEqual([
    "2027-02-01",
    "2027-01-01",
  ]);
  expect(list("billing.document")).toHaveLength(2);
});

describe("two caris made one, each with its opening balance", () => {
  const FAR = "2027-06-30";
  /** The 10.000 and the 6.000 of one firm's two cards. */
  const openTwo = (
    side: "opening_balance" | "opening_payable" = "opening_balance"
  ) => {
    const books = openSchedules();
    const [keep, gone] = [
      books.account("Ada", { [side]: 1_000_000 }),
      books.account("Ada Ltd.", { [side]: 600_000 }),
    ];
    const days = () =>
      Object.fromEntries(
        books.dues().map((due) => [due.open_amount, due.due_date])
      );
    const dueOf = (amount: number) =>
      books.dues().find((due) => due.open_amount === amount) as Due;
    const postpone = (amount: number, dueDate: string) =>
      books.call("schedules.postpone", { id: dueOf(amount).id, dueDate });
    return {
      ...books,
      keep,
      days,
      postpone,
      merge: () =>
        books.call("party.duplicates.merge", { keep: keep.id, merge: gone.id }),
      unmerge: () =>
        books.call("party.duplicates.unmerge", {
          merge: books.call<Id>("party.duplicates.merged", { account: keep.id })
            .id,
        }),
    };
  };

  test("late interest is asked for on both, month after month", () => {
    const { call, keep, later, merge, rule } = openTwo();
    rule({ latePct: 300, graceDays: 0 });
    merge();
    const suggested = () =>
      call<{ lines: { amount: number }[] }>("schedules.lateCharge.suggest", {
        account: keep.id,
      }).lines.map(({ amount }) => amount);
    later(30);
    expect(suggested()).toEqual([30_000, 18_000]);
    call("schedules.lateCharge.draft", { account: keep.id });
    expect(suggested()).toEqual([]);
    later(30);
    expect(suggested()).toEqual([30_000, 18_000]);
  });

  test.each([
    ["owed to us", "opening_balance"],
    ["owed by us", "opening_payable"],
  ] as const)("a day postponed stays with its own, %s", (_, side) => {
    const { days, merge, postpone, unmerge } = openTwo(side);
    const own = days()[1_000_000];
    postpone(600_000, "2027-01-20");
    const before = days();
    merge();
    expect(days()).toEqual({ 600_000: "2027-01-20", 1_000_000: own });
    unmerge();
    expect(days()).toEqual(before);
    merge();
    postpone(600_000, "2027-02-10");
    expect(days()).toEqual({ 600_000: "2027-02-10", 1_000_000: own });
    postpone(1_000_000, "2027-01-15");
    expect(days()).toEqual({
      600_000: "2027-02-10",
      1_000_000: "2027-01-15",
    });
  });

  test("one collection closes both with their discounts", () => {
    const { call, keep, merge, postpone, rule, state, till } = openTwo();
    rule({ earlyPct: 1_000, earlyMinDays: 5 });
    postpone(1_000_000, FAR);
    postpone(600_000, FAR);
    merge();
    call("billing.collect", {
      account: keep.id,
      amount: 900_000 + 540_000,
      place: till.id,
      document: null,
      discount: true,
    });
    expect(state(keep)).toMatchObject({ balance: 0 });
  });
});
