import { describe, expect, test } from "vitest";
import { SAMPLE } from "../../host/sample";

import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { openBooks } from "../support/books";

type Id = { readonly id: string };
type CodeLine = {
  readonly type: string;
  readonly code: string;
  readonly side: string;
  readonly label: string;
  readonly value: string | null;
  readonly suggestion: string | null;
  readonly isOptional: boolean;
};
type Check = {
  readonly hash: string;
  readonly isOver: boolean;
  readonly isLocked: boolean;
  readonly vouchers: number;
  readonly total: number;
  readonly missing: readonly CodeLine[];
  readonly drafts: readonly { readonly id: string }[];
};
type Cell = string | number | null;

const PERIOD = { period: "2026-12" };

/** Books whose clock stands after December, with what a test writes and reads of them. */
const openMonth = () => {
  let engine: BookkeepingWorld | undefined;
  const books = openBooks({
    sector: {
      operations: (world) => {
        engine = world;
        return {};
      },
    },
  });
  const { call } = books;
  const check = (period = PERIOD.period): Check =>
    call("accountingExport.check", { period });
  const giveCodes = (
    items: readonly CodeLine[],
    valueOf: (line: CodeLine) => string = ({ code, suggestion, type }) =>
      suggestion ?? `${type}:${code}`
  ): void => {
    call("accountingExport.codes.save", {
      items: items.map((line) => ({
        type: line.type,
        code: line.code,
        side: line.side,
        value: valueOf(line),
      })),
    });
  };
  /** Closes a month as it stands. */
  const build = (period = PERIOD.period): Id =>
    call("accountingExport.build", { period, hash: check(period).hash });
  return {
    ...books,
    check,
    /** Writes what only an earlier or a damaged file could hold. */
    write: (sql: string): void => {
      (engine as BookkeepingWorld).data.db.prepare(sql).run();
    },
    giveCodes,
    build,
    /** The rows of the file: voucher, code, cari, debit and credit in lira. */
    rowsOf: ({ id }: Id) => {
      const { tables } = call<{ tables: { rows: Cell[][] }[] }>(
        "outputs.excel",
        { output: "accounting-export", record: id }
      );
      return (tables[0]?.rows ?? []).map((row) => ({
        voucher: row[0],
        date: row[1],
        code: row[3],
        party: row[6],
        debit: row[9],
        credit: row[10],
        foreign: row[11],
        currency: row[12],
      }));
    },
    issue: (
      type: string,
      account: Id,
      line: object = {},
      more: object = {}
    ): string => {
      const start = call<object>("billing.document.start", {
        type,
        account: account.id,
      });
      const { id, version } = call<Id & { version: number }>(
        "billing.document.write",
        {
          ...start,
          id: null,
          version: null,
          type,
          date: "2026-12-20",
          accountId: account.id,
          lines: [
            {
              description: "Bakım",
              quantity: 10_000,
              unitPrice: 10_000_000,
              vatRate: 2_000,
              ...line,
            },
          ],
          ...more,
        }
      );
      call("billing.invoice.issue", { id, version });
      return id;
    },
  };
};

/** Each voucher's codes with their signed lira, for reading a test's expectation. */
const written = (
  rows: ReturnType<ReturnType<typeof openMonth>["rowsOf"]>
): Record<string, Record<string, number>> => {
  const vouchers: Record<string, Record<string, number>> = {};
  for (const { code, credit, debit, voucher } of rows) {
    const legs = (vouchers[String(voucher)] ??= {});
    legs[String(code)] =
      (legs[String(code)] ?? 0) + Number(debit ?? 0) - Number(credit ?? 0);
  }
  return vouchers;
};

describe("a month handed to the accountant", () => {
  // S13 of the engine document.
  test("codes are asked for first, then the month is written and locked", () => {
    const books = openMonth();
    const { build, call, check, giveCodes, refused, rowsOf } = books;
    const ada = books.account("Ada", { opening_balance: 5_000 });
    const till = books.save("treasury.account", {
      name: "Merkez kasa",
      kind: "cash",
      opening_balance: 100_000,
    });
    const rent = books.save("treasury.category", {
      name: "Kira",
      kind: "expense",
    });
    books.issue("sales_invoice", ada, {});
    call("treasury.quickExpense", {
      account: till.id,
      category: rent.id,
      amount: 12_000,
      date: "2026-12-21",
      vat_rate: 2_000,
    });
    call("billing.document.write", {
      ...call<object>("billing.document.start", {
        type: "sales_invoice",
        account: ada.id,
      }),
      id: null,
      version: null,
      type: "sales_invoice",
      date: "2026-12-22",
      accountId: ada.id,
      lines: [
        {
          description: "Parça",
          quantity: 10_000,
          unitPrice: 1_000_000,
          vatRate: 2_000,
        },
      ],
    });
    expect(check()).toMatchObject({ isOver: false, isLocked: false });
    expect(
      refused("accountingExport.build", { ...PERIOD, hash: check().hash })
    ).toMatchObject({
      code: "INVALID",
      fields: [{ field: "period" }],
    });
    books.later(20);
    const found = check();
    expect(found).toMatchObject({ isOver: true, vouchers: 2, total: 132_000 });
    expect(found.drafts).toHaveLength(1);
    expect(found.missing.map(({ label }) => label)).toEqual([
      "Müşteri",
      "Merkez kasa",
      "Kira",
      "Satış faturası",
      "%20 KDV (hesaplanan)",
      "%20 KDV (indirilecek)",
    ]);
    giveCodes(found.missing, ({ label, suggestion }) => suggestion ?? label);
    expect(check().missing).toEqual([]);
    const run = build();
    expect(written(rowsOf(run))).toEqual({
      "2026-12-00001": { "120": 1200, "600": -1000, "391": -200 },
      "2026-12-00002": { "100": -120, Kira: 100, "191": 20 },
    });
    expect(rowsOf(run)[0]).toMatchObject({ date: "2026-12-20", party: "Ada" });
    expect(call("accountingExport.runs")).toMatchObject([
      { id: run.id, period: "2026-12", rowCount: 6, total: 132_000 },
    ]);
    expect(
      call<{ html: string }>("outputs.render", {
        output: "accounting-export",
        record: run.id,
      }).html
    ).toContain("Aralık 2026");
    expect(check().isLocked).toBe(true);
    expect(
      refused("party.quickMovement", {
        account: ada.id,
        amount: 100,
        date: "2026-12-30",
      })
    ).toMatchObject({ code: "PERIOD_LOCKED" });

    // Opened and changed, the month is not the one that was given.
    const [lock] = call<{ version: number }[]>("settings.period.list");
    call("settings.period.unlock", { version: lock?.version });
    books.entry(ada, 700, { date: "2026-12-30" });
    expect(
      refused("outputs.excel", { output: "accounting-export", record: run.id })
    ).toMatchObject({ code: "WRONG_STATUS" });
    giveCodes(check().missing);
    call("settings.period.lock", { through: "2026-11-30" });
    build();
    expect(call<Id[]>("accountingExport.runs")).toHaveLength(2);
    // A lock that already reaches past the month stays where it is.
    build();
    expect(call("settings.period.list")).toMatchObject([
      { lockedThrough: "2026-12-31" },
    ]);
  });

  test("a line without a code stops no month: it is in the file, its code left empty", () => {
    const books = openMonth();
    const { build, check, giveCodes, rowsOf } = books;
    const ada = books.account("Ada");
    books.entry(ada, 700, { date: "2026-12-20" });
    books.later(20);
    const { missing } = check();
    const [first, ...others] = missing;
    giveCodes(others, ({ label }) => label);
    expect(check().missing).toMatchObject([{ label: first?.label }]);
    const run = build();
    const rows = rowsOf(run);
    expect(rows).toHaveLength(2);
    expect(rows.filter(({ code }) => (code ?? "") === "")).toHaveLength(1);
    expect(check().isLocked).toBe(true);
  });

  test("every draft of the month is counted and every month given stays listed", () => {
    const books = openMonth();
    const { build, call, check, giveCodes, write } = books;
    const ada = books.account("Ada");
    books.issue("sales_invoice", ada);
    const start = call<object>("billing.document.start", {
      type: "sales_invoice",
      account: ada.id,
    });
    const line = { description: "Parça", quantity: 10_000, vatRate: 2_000 };
    for (let count = 0; count < 104; count += 1)
      call("billing.document.write", {
        ...start,
        id: null,
        version: null,
        type: "sales_invoice",
        date: "2026-12-22",
        accountId: ada.id,
        lines: [{ ...line, unitPrice: 1_000_000 }],
      });
    books.later(20);
    expect(check().drafts).toHaveLength(104);
    giveCodes(check().missing);
    const { id } = build();
    // As many closings as nine years leave; no id of its own has an "x" in it.
    write("CREATE TEMP TABLE copy AS SELECT * FROM bookkeeping_export_run");
    for (let count = 0; count < 104; count += 1) {
      write(
        `UPDATE copy SET id = substr(id, 1, 32) || 'x${String(count + 100)}'`
      );
      write("INSERT INTO bookkeeping_export_run SELECT * FROM copy");
    }
    const runs = call<Id[]>("accountingExport.runs");
    expect(runs).toHaveLength(105);
    expect(runs.map((run) => run.id)).toContain(id);
  });

  test("a month closes whole or not at all, and once however often it is tried", () => {
    const books = openMonth();
    const { build, call, check, giveCodes, refused, rowsOf } = books;
    const ada = books.account("Ada");
    books.issue("sales_invoice", ada);
    const locks = () => call<unknown[]>("settings.period.list");
    const kept = () => call<unknown[]>("accountingExport.runs");
    const file = (record: string) =>
      refused("outputs.excel", { output: "accounting-export", record });
    expect(file(PERIOD.period)).toMatchObject({ code: "INVALID" });
    books.later(20);
    giveCodes(check().missing);

    // The file is made of the open month; making it writes nothing.
    const before = rowsOf({ id: PERIOD.period });
    expect(before).toHaveLength(3);
    expect([locks(), kept()]).toEqual([[], []]);

    // The month changed after its file was made: neither locked nor kept.
    const { hash } = check();
    books.issue("sales_invoice", ada);
    expect(
      refused("accountingExport.build", { ...PERIOD, hash })
    ).toMatchObject({ code: "CONFLICT" });
    expect([locks(), kept()]).toEqual([[], []]);

    // The run cannot be written: its lock goes with it. The lock cannot: no run is left.
    for (const table of ["bookkeeping_export_run", "access_period_lock"]) {
      books.write(
        `CREATE TRIGGER full_disk BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'disk full'); END`
      );
      expect(() => build()).toThrow();
      books.write("DROP TRIGGER full_disk");
      expect([locks(), kept()]).toEqual([[], []]);
    }

    const first = build();
    expect(rowsOf(first)).toEqual(rowsOf({ id: PERIOD.period }));
    expect(build()).toEqual(first);
    expect(kept()).toHaveLength(1);
    expect(locks()).toHaveLength(1);

    // Opened again and taken back, the month's record stays; closed again it is a hand-over of its own.
    const unlock = () => {
      const [lock] = call<{ version: number }[]>("settings.period.list");
      call("settings.period.unlock", { version: lock?.version });
    };
    unlock();
    expect(kept()).toHaveLength(1);
    call("core.undo");
    expect(locks()).toHaveLength(1);
    expect(build()).toEqual(first);
    unlock();
    const second = build();
    expect(second).not.toEqual(first);
    expect(kept()).toHaveLength(2);
    expect(rowsOf(first)).toEqual(rowsOf(second));
    // Closing is no step "Geri al" takes back: the month is opened by its own button.
    expect(call("core.undo.peek")).not.toMatchObject({
      label: expect.stringContaining("aktar"),
    });
  });

  test("every kind of money and debt stands against its own account", () => {
    const books = openMonth();
    const { account, build, call, check, giveCodes, rowsOf, save } = books;
    const ada = account("Ada");
    const ova = account("Ova", { kind: "supplier" });
    const hans = account("Hans", { currency: "EUR" });
    const till = save("treasury.account", {
      name: "Kasa",
      kind: "cash",
      opening_balance: 1_000_000,
    });
    const bank = save("treasury.account", { name: "Banka", kind: "bank" });
    const euro = save("treasury.account", {
      name: "Euro",
      kind: "bank",
      currency: "EUR",
    });
    const interest = save("treasury.category", {
      name: "Faiz",
      kind: "income",
    });
    // A purchase whose VAT is partly withheld and a receipt with stopaj.
    books.issue(
      "purchase_invoice",
      ova,
      {
        withholding: { code: "624" },
      },
      { externalRef: "OVA-1" }
    );
    books.issue("freelance_receipt", ada, { stopajRate: 2_000 });
    const pay = (channel: string, who: Id, place: Id, more: object = {}) =>
      call<Id>(channel, {
        account: who.id,
        amount: 10_000,
        place: place.id,
        method: "cash",
        date: "2026-12-21",
        accept: ["over_debt"],
        ...more,
      });
    pay("billing.collect", ada, till);
    pay("billing.collect", hans, euro, {
      rate: 50_000_000,
      method: "wire_transfer",
    });
    call("treasury.transfer", {
      from: till.id,
      to: bank.id,
      amount: 20_000,
      to_amount: null,
      from_rate: null,
      to_rate: null,
      date: "2026-12-21",
      description: null,
    });
    call("treasury.quickExpense", {
      account: bank.id,
      category: interest.id,
      kind: "income",
      amount: 300,
      date: "2026-12-21",
    });
    books.entry(ada, 500, { date: "2026-12-21" });
    // Written and taken back in the month: the accountant never hears of it.
    const wrong = books.entry(ada, 900, { date: "2026-12-21" });
    call("party.movement:remove", {
      id: wrong,
      version: books.get("party.movement", wrong).version,
    });
    const { ids } = call<{ ids: string[] }>("cheques.receive", {
      account: ada.id,
      date: "2026-12-21",
      items: [
        {
          kind: "cheque",
          number: "1",
          due_date: "2026-12-22",
          amount: 40_000,
          bank: "Ziraat",
        },
      ],
    });
    call("cheques.move", { ids, to: "collected", place: bank.id });
    books.later(20);
    giveCodes(check().missing, ({ code, label, type }) =>
      type === "vat_rate" || type === "withholding" ? label : (label ?? code)
    );
    const rows = rowsOf(build());
    expect(Object.values(written(rows))).toEqual(
      expect.arrayContaining([
        {
          Tedarikçi: -1160,
          "Alış faturası": 1000,
          "%20 KDV (indirilecek)": 200,
          "KDV tevkifatı (alışta kesilen)": -40,
        },
        {
          Müşteri: 1000,
          "Serbest meslek makbuzu": -1000,
          "%20 KDV (hesaplanan)": -200,
          "Stopaj (sizden kesilen)": 200,
        },
        { Kasa: 100, Müşteri: -100 },
        { Euro: 5000, Müşteri: -5000 },
        { Kasa: -200, Banka: 200 },
        { Banka: 3, Faiz: -3 },
        { Müşteri: 5, "Elle yazılan cari ve kasa hareketleri": -5 },
        { Müşteri: -400, "Alınan çekler": 400 },
        { Banka: 400, "Alınan çekler": -400 },
      ])
    );
    expect(Object.values(written(rows))).toHaveLength(9);
    expect(rows.filter(({ currency }) => currency === "EUR")).toMatchObject([
      { foreign: 100 },
      { foreign: 100 },
    ]);
  });

  test("a discount, a bank's fee, a till's gap and a rate that moved are told apart", () => {
    const books = openMonth();
    const { account, build, call, check, giveCodes, rowsOf, save } = books;
    const ada = account("Ada");
    const hans = account("Hans", { currency: "EUR" });
    const till = save("treasury.account", { name: "Kasa", kind: "cash" });
    const bank = save("treasury.account", {
      name: "Banka",
      kind: "bank",
      opening_balance: 1_000_000,
    });
    const euro = save("treasury.account", {
      name: "Euro",
      kind: "bank",
      currency: "EUR",
    });
    call("schedules.rule.save", {
      version: null,
      earlyPct: 1_000,
      earlyMinDays: 1,
      latePct: 0,
      graceDays: 0,
    });
    const invoice = books.issue(
      "sales_invoice",
      ada,
      {},
      { dueDate: "2027-02-01" }
    );
    call("billing.collect", {
      account: ada.id,
      amount: 108_000,
      place: till.id,
      method: "cash",
      document: invoice,
      discount: true,
    });
    for (const rate of [50_000_000, 30_000_000]) {
      books.issue("sales_invoice", hans, {}, { rate: 40_000_000 });
      call("billing.collect", {
        account: hans.id,
        amount: 120_000,
        place: euro.id,
        method: "wire_transfer",
        date: "2026-12-22",
        rate,
      });
    }
    call("treasury.transfer", {
      from: euro.id,
      to: bank.id,
      amount: 1_000,
      to_amount: 49_000,
      from_rate: 50_000_000,
      to_rate: null,
      date: "2026-12-22",
      description: null,
    });
    const { ids } = call<{ ids: string[] }>("cheques.receive", {
      account: ada.id,
      items: [
        {
          kind: "cheque",
          number: "1",
          due_date: "2026-12-22",
          amount: 40_000,
          bank: "Ziraat",
        },
      ],
    });
    call("cheques.move", {
      ids,
      to: "collected",
      place: bank.id,
      fee: 500,
    });
    for (const counted of [107_000, 108_500]) {
      call("treasury.session.open", { accounts: [till.id] });
      const { tills } = call<{
        tills: { summary: { session: { id: string } } }[];
      }>("treasury.session.read");
      call("treasury.session.close", {
        counts: [
          {
            session: tills[0]?.summary.session.id,
            counted,
            breakdown: [{ value: 500, count: counted / 500 }],
            note: "Sayım",
          },
        ],
      });
    }
    books.later(20);
    giveCodes(check().missing, ({ label }) => label);
    const vouchers = Object.values(written(rowsOf(build())));
    expect(vouchers).toEqual(
      expect.arrayContaining([
        { Müşteri: -120, "Müşteriye erken ödeme iskontosu": 120 },
        { Müşteri: 12_000, "Kur kazancı": -12_000 },
        { Müşteri: -12_000, "Kur kaybı": 12_000 },
        { Euro: -490, Banka: 490 },
        { Banka: -5, "Banka masrafı": 5 },
        { Kasa: -10, "Kasa sayım noksanı": 10 },
        { Kasa: 15, "Kasa sayım fazlası": -15 },
      ])
    );
  });

  test("a document taken back in a later month is turned round there; returns, cheques and notes stand on their own accounts", () => {
    const books = openMonth();
    const { account, build, call, check, giveCodes, rowsOf } = books;
    const ada = account("Ada");
    const mill = account("Değirmen", { kind: "supplier" });
    const undone = books.issue("sales_invoice", ada);
    const giveBack = (id: string): void => {
      const back = call<Id>("billing.invoice.return", { id });
      const { document } = call<{ document: { version: number } }>(
        "billing.document.view",
        back
      );
      call("billing.invoice.issue", { ...back, version: document.version });
    };
    giveBack(books.issue("sales_invoice", ada));
    giveBack(books.issue("purchase_invoice", mill, {}, { externalRef: "D-1" }));
    const paper = { due_date: "2027-01-20", bank: null };
    call("cheques.issue", {
      account: mill.id,
      items: [
        { ...paper, kind: "promissory_note", number: "S-1", amount: 25_000 },
        {
          ...paper,
          kind: "cheque",
          number: "C-1",
          amount: 35_000,
          bank: "Ziraat",
        },
      ],
    });
    books.later(20);
    giveCodes(check().missing, ({ label }) => label);
    const sale = {
      Müşteri: 1_200,
      "Satış faturası": -1_000,
      "%20 KDV (hesaplanan)": -200,
    };
    expect(Object.values(written(rowsOf(build())))).toEqual([
      sale,
      sale,
      {
        Tedarikçi: -1_200,
        "Alış faturası": 1_000,
        "%20 KDV (indirilecek)": 200,
      },
      {
        Müşteri: -1_200,
        "Satış iade faturası": 1_000,
        "%20 KDV (indirilecek)": 200,
      },
      {
        Tedarikçi: 1_200,
        "Alış iade faturası": -1_000,
        "%20 KDV (hesaplanan)": -200,
      },
      { Tedarikçi: 250, "Verilen senetler": -250 },
      { Tedarikçi: 350, "Verilen çekler": -350 },
    ]);
    call("billing.document.cancel", { id: undone, reason: "Yanlış kesildi" });
    books.later(30);
    expect(check("2027-01")).toMatchObject({ vouchers: 1, missing: [] });
    expect(Object.values(written(rowsOf(build("2027-01"))))).toEqual([
      Object.fromEntries(
        Object.entries(sale).map(([code, amount]) => [code, -amount])
      ),
    ]);
  });

  test("a group's own code goes before the document's; an emptied code is asked for again", () => {
    const books = openMonth();
    const { build, call, check, giveCodes, refused, rowsOf, save } = books;
    const ada = books.account("Ada");
    const filters = save("catalog.group", { name: "Filtre" });
    const filter = books.product("Yağ filtresi", { group: filters.id });
    const [goods] = call<{ variant: string; itemType: string }[]>(
      "billing.goods.find",
      { search: "Yağ" }
    );
    books.issue("sales_invoice", ada, {
      item: { type: goods?.itemType, id: goods?.variant },
      description: filter["name"],
    });
    books.later(20);
    giveCodes(check().missing);
    const all = call<CodeLine[]>("accountingExport.codes");
    const own = all.filter(
      ({ label, side }) => label.startsWith("Filtre") && side === "credit"
    );
    expect(own).toMatchObject([{ label: "Filtre (satış)", isOptional: true }]);
    giveCodes(own, () => "600.01");
    giveCodes(own, () => "600.02");
    giveCodes(own, () => "600.02");
    expect(rowsOf(build()).map(({ code }) => code)).toEqual([
      "120",
      "600.02",
      "391",
    ]);
    giveCodes(own, () => "");
    giveCodes(own, () => "");
    const customers = all.filter(({ code }) => code === "customer");
    giveCodes(customers, () => "");
    expect(check().missing).toHaveLength(1);
    call("core.undo");
    expect(check().missing).toEqual([]);
    expect(
      refused("accountingExport.codes.save", {
        items: [{ type: "category", code: "yok", side: "both", value: "1" }],
      })
    ).toMatchObject({ code: "NOT_FOUND" });
    expect(
      refused("accountingExport.build", { period: "2026-10", hash: "" })
    ).toMatchObject({ code: "INVALID" });
    expect(
      refused("outputs.excel", { output: "accounting-export", record: "yok" })
    ).toMatchObject({ code: "NOT_FOUND" });
  });

  test("a line of an unknown kind is asked about, never left out", () => {
    const books = openMonth();
    const ada = books.account("Ada");
    const till = books.save("treasury.account", {
      name: "Kasa",
      kind: "cash",
      opening_balance: 1_000,
    });
    const rent = books.save("treasury.category", {
      name: "Depo kirası",
      kind: "expense",
    });
    const scrap = books.save("treasury.category", {
      name: "Hurda satışı",
      kind: "income",
    });
    const spend = {
      account: till.id,
      category: rent.id,
      kind: "expense",
      date: "2026-12-21",
    };
    books.call("treasury.quickExpense", { ...spend, amount: 100 });
    books.entry(ada, 500, { date: "2026-12-21" });
    books.later(20);
    const codeOf = (value: string) =>
      [
        {
          type: "category",
          code: rent.id,
          side: "both",
          label: "",
          value: null,
          suggestion: null,
          isOptional: false,
        },
      ].map((line) => ({ ...line, value }));
    books.giveCodes(codeOf("770"), ({ value }) => value as string);
    // What went out of use since is still asked about by the month that used it.
    books.call("treasury.quickExpense", {
      ...spend,
      kind: "income",
      category: scrap.id,
      amount: 120,
      vat_rate: 2_000,
    });
    books.call("treasury.quickExpense", { ...spend, amount: 1_020 });
    books.call("treasury.category:remove", {
      id: scrap.id,
      version: books.get("treasury.category", scrap.id).version,
    });
    books.save(
      "treasury.account",
      { is_active: false },
      books.get("treasury.account", till.id)
    );
    expect(books.check().missing).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "Hurda satışı" }),
        expect.objectContaining({ label: "Kasa" }),
        expect.objectContaining({ label: "%20 KDV (hesaplanan)" }),
      ])
    );
    expect(books.get("treasury.category", rent.id)).toMatchObject({
      accounting_code: "770",
    });
    books.giveCodes(codeOf(""), () => "");
    expect(books.check().missing.map(({ code }) => code)).toContain(rent.id);
    books.write("UPDATE treasury_movement SET category_id = NULL");
    books.write("UPDATE party_contact SET kind = 'other'");
    expect(books.check().missing).toMatchObject([
      { type: "treasury_account", label: "Kasa" },
      { type: "other", code: "manual" },
      { type: "party_kind", code: "other", label: "other" },
    ]);
  });

  test("the sample's books balance, voucher by voucher", () => {
    const books = openBooks({ sector: { sample: SAMPLE } });
    books.call("sample.load");
    books.later(40);
    for (const period of ["2026-10", "2026-11", "2026-12"]) {
      const { missing } = books.call<Check>("accountingExport.check", {
        period,
      });
      books.call("accountingExport.codes.save", {
        items: missing.map(({ code, side, type }) => ({
          type,
          code,
          side,
          value: "1",
        })),
      });
      if (
        books.call<Check>("accountingExport.check", { period }).vouchers === 0
      )
        continue;
      const { id } = books.call<Id>("accountingExport.build", {
        period,
        hash: books.call<Check>("accountingExport.check", { period }).hash,
      });
      const { tables } = books.call<{ tables: { rows: Cell[][] }[] }>(
        "outputs.excel",
        { output: "accounting-export", record: id }
      );
      const sums = new Map<Cell, number>();
      for (const row of tables[0]?.rows ?? [])
        sums.set(
          row[0] as Cell,
          (sums.get(row[0] as Cell) ?? 0) +
            Math.round(Number(row[9] ?? 0) * 100) -
            Math.round(Number(row[10] ?? 0) * 100)
        );
      expect([...sums.values()].every((sum) => sum === 0)).toBe(true);
    }
  });
});
