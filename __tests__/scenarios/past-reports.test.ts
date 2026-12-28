import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { pastReports } from "@handijitcom/engine-bookkeeping-and-finance/testing";
import { describe, expect, test } from "vitest";

import { openBooks } from "../support/books";
import { packHistory } from "../support/copies";

// A day gone by keeps its reports: what is taken back, changed or refused on a later day is written
// on that day. Everything the books can write is written on TODAY and undone two days later.

const [TODAY, LATER] = ["2026-12-22", "2026-12-24"] as const;

type Id = { readonly id: string };
type Values = Readonly<Record<string, unknown>>;

const openDays = () => {
  let engine: BookkeepingWorld | undefined;
  const books = openBooks({
    sector: {
      operations: (world) => {
        engine = world;
        return {};
      },
    },
  });
  const { call, save } = books;
  const till = save("treasury.account", {
    name: "Merkez kasa",
    kind: "cash",
    opening_balance: 10_000_000,
  });
  const bank = save("treasury.account", { name: "Halkbank", kind: "bank" });
  const issueDraft = ({ id }: Id): string => {
    const { document } = call<{ document: { version: number } }>(
      "billing.document.view",
      { id }
    );
    call("billing.invoice.issue", {
      id,
      version: document.version,
      accept: ["future_date"],
    });
    return id;
  };
  const issue = (type: string, account: Id, more: object = {}): string =>
    issueDraft(
      call<Id>("billing.document.write", {
        type,
        date: TODAY,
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
      })
    );
  const cancel = (id: string, date?: string): unknown =>
    call("billing.document.cancel", {
      id,
      reason: "Yanlış kişiye kesildi",
      ...(date === undefined ? {} : { date }),
    });
  const cheque = (way: "receive" | "issue", account: Id, no: string): string =>
    call<{ ids: string[] }>(`cheques.${way}`, {
      account: account.id,
      items: [
        {
          kind: "cheque",
          number: no,
          bank: "Akbank",
          due_date: TODAY,
          amount: 50_000,
        },
      ],
    }).ids[0] as string;
  const rows = (id: string, period: object, grouping: string | null = null) =>
    call<{ rows: { values: Values }[] }>("dashboard.report.page", {
      id,
      request: { grouping, filters: { period } },
    }).rows.map(({ values }) => values);
  return {
    ...books,
    till,
    bank,
    issue,
    issueDraft,
    cancel,
    cheque,
    rows,
    pack: (): void => packHistory(engine as BookkeepingWorld),
    of: (id: string, day: string) => rows(id, { from: day, to: day }),
  };
};
type Days = ReturnType<typeof openDays>;

/** Writes something on TODAY and answers what takes it back, or changes it, later. */
const WRITTEN: readonly [string, (days: Days) => () => unknown][] = [
  ...(
    [
      ["a sales invoice", "sales_invoice", {}],
      ["a purchase invoice", "purchase_invoice", { externalRef: "OVA-7" }],
      ["a sales return", "sales_return", {}],
      ["a purchase return", "purchase_return", {}],
      ["a freelancer's receipt", "freelance_receipt", {}],
      ["an expense voucher", "expense_voucher", {}],
    ] as const
  ).map(([name, type, more]): [string, (days: Days) => () => unknown] => [
    `${name}, cancelled`,
    ({ account, cancel, issue }) => {
      const id = issue(type, account("Ada", { kind: "both" }), more);
      return () => cancel(id);
    },
  ]),
  [
    "an invoice in euro, cancelled",
    ({ account, cancel, issue }) => {
      const id = issue("sales_invoice", account("Ada", { currency: "EUR" }), {
        currency: "EUR",
        rate: 50_000_000,
      });
      return () => cancel(id);
    },
  ],
  [
    "an invoice with a withholding, returned",
    ({ account, call, issue, issueDraft }) => {
      const id = issue("sales_invoice", account("Ada"), {
        lines: [
          {
            description: "Taşıma",
            quantity: 10_000,
            unitCode: "C62",
            unitPrice: 9_000_000,
            vatRate: 2_000,
            withholding: { code: "624" },
          },
        ],
      });
      return () => issueDraft(call<Id>("billing.invoice.return", { id }));
    },
  ],
  [
    "a late charge, cancelled",
    ({ account, call, cancel, entry, issueDraft }) => {
      call("schedules.rule.save", {
        version: null,
        earlyPct: 0,
        earlyMinDays: 0,
        latePct: 300,
        graceDays: 0,
      });
      const ada = account("Ada");
      entry(ada, 1_000_000, { date: "2026-11-01", due_date: "2026-11-10" });
      const id = issueDraft(
        call<Id>("schedules.lateCharge.draft", { account: ada.id })
      );
      return () => cancel(id);
    },
  ],
  [
    "an early payment with its discount, taken back",
    ({ account, call, issue }) => {
      call("schedules.rule.save", {
        version: null,
        earlyPct: 1_000,
        earlyMinDays: 1,
        latePct: 0,
        graceDays: 0,
      });
      const ada = account("Ada");
      const document = issue("sales_invoice", ada, { dueDate: "2027-01-30" });
      const { id } = call<Id>("billing.collect", {
        account: ada.id,
        amount: 100_000,
        document,
        accept: ["over_debt"],
      });
      return () => call("treasury.movement.takeBack", { id });
    },
  ],
  [
    "a payment, taken back",
    ({ account, call, till }) => {
      const { id } = call<Id>("billing.pay", {
        account: account("Ova", { kind: "supplier" }).id,
        amount: 5_000,
        place: till.id,
      });
      return () => call("treasury.movement.takeBack", { id });
    },
  ],
  [
    "an expense with its VAT, taken back",
    ({ call, save, till }) => {
      const { id } = call<Id>("treasury.quickExpense", {
        account: till.id,
        category: save("treasury.category", { name: "Yakıt" }).id,
        amount: 12_000,
        vat_rate: 2_000,
      });
      return () => call("treasury.movement.takeBack", { id });
    },
  ],
  [
    "a transfer, taken back",
    ({ bank, call, till }) => {
      const { id } = call<Id>("treasury.transfer", {
        from: till.id,
        to: bank.id,
        amount: 7_000,
      });
      return () => call("treasury.movement.takeBack", { id });
    },
  ],
  [
    "a cheque sent to the bank, then dishonoured",
    ({ account, bank, call, cheque }) => {
      const id = cheque("receive", account("Ada"), "A-1");
      call("cheques.move", {
        ids: [id],
        to: "sent_for_collection",
        place: bank.id,
      });
      return () =>
        call("cheques.move", {
          ids: [id],
          to: "bounced",
          fee: 250,
          bank_note: "Karşılığı yoktur",
          bank_liability: 0,
        });
    },
  ],
  [
    "a cheque paid by the bank, its last step taken back",
    ({ account, bank, call, cheque }) => {
      const id = cheque("issue", account("Ova", { kind: "supplier" }), "B-1");
      call("cheques.move", { ids: [id], to: "paid", place: bank.id });
      return () => call("cheques.takeBack", { id });
    },
  ],
  [
    "a bank line written to a cari, taken apart",
    ({ account, bank, call, list }) => {
      call("reconciliation.file.import", {
        account: bank.id,
        fileName: "aralik.xlsx",
        rows: [["22.12.2026", "HAVALE ADA", "90,00"]],
        mapping: { date: 0, description: 1, amount: 2 },
        firstRow: 2,
      });
      const line = list("reconciliation.line", {})[0]?.id;
      call("reconciliation.match", {
        items: [
          { line, target: { kind: "account", account: account("Ada").id } },
        ],
      });
      return () => call("reconciliation.unmatch", { line, takeBack: true });
    },
  ],
  [
    "a line by hand, removed",
    ({ account, call, entry, get }) => {
      const id = entry(account("Ada"), 10_000, { description: "Elden" });
      const { version } = get("party.movement", id);
      return () => call("party.movement:remove", { id, version });
    },
  ],
  [
    "a till counted, its money moved the days after",
    ({ call, till }) => {
      const close = (counted: number): void => {
        call("treasury.session.open", { accounts: [till.id] });
        const { tills } = call<{
          tills: { summary: { session: Id } | null }[];
        }>("treasury.session.read", {});
        call("treasury.session.close", {
          counts: tills.flatMap(({ summary }) =>
            summary === null
              ? []
              : [{ session: summary.session.id, counted, note: "Eksik" }]
          ),
          accept: ["large_difference"],
        });
      };
      close(9_999_000);
      return () => close(9_000_000);
    },
  ],
];

describe("a day gone by keeps its reports", () => {
  test.each(WRITTEN)("%s", (_, write) => {
    const days = openDays();
    const undo = write(days);
    const before = pastReports(days, TODAY);
    // Each report of a period is read; a new one joins them by itself.
    expect(Object.keys(before).sort()).toEqual([
      "billing.trade",
      "billing.vat",
      "dashboard.daily",
      "treasury.day-ends",
      "treasury.income-expense",
      "treasury.movements",
    ]);
    days.later(2);
    undo();
    expect(pastReports(days, TODAY)).toEqual(before);
    // Nor do they change once the journal of those days is packed away.
    const after = pastReports(days, LATER);
    days.pack();
    expect(pastReports(days, TODAY)).toEqual(before);
    expect(pastReports(days, LATER)).toEqual(after);
  });

  test("a cancelled document comes off on the day it was cancelled, and its row says so", () => {
    const days = openDays();
    const { account, cancel, issue, later, of, rows } = days;
    const [ada, ova] = [account("Ada"), account("Ova", { kind: "supplier" })];
    const [sold, bought] = [
      issue("sales_invoice", ada),
      issue("purchase_invoice", ova, { externalRef: "OVA-7" }),
    ];
    later(2);
    cancel(sold);
    cancel(bought);
    expect(of("dashboard.daily", TODAY)).toMatchObject([
      { sold: 12_000, bought: 12_000 },
    ]);
    expect(of("dashboard.daily", LATER)).toMatchObject([
      { sold: -12_000, bought: -12_000 },
    ]);
    const trade = of("billing.trade", LATER);
    expect(trade).toHaveLength(2);
    expect(trade).toContainEqual(
      expect.objectContaining({
        type_name: "Satış faturası iptali",
        party_name: "Ada",
        quantity: -10_000,
        sold: -10_000,
        bought: 0,
      })
    );
    expect(trade).toContainEqual(
      expect.objectContaining({
        type_name: "Alış faturası iptali",
        number: "OVA-7",
        sold: 0,
        bought: -10_000,
      })
    );
    expect(of("billing.vat", LATER)).toContainEqual(
      expect.objectContaining({
        type_name: "Satış faturası iptali",
        base: -10_000,
        vat: -2_000,
        net_vat: -2_000,
      })
    );
    // The month has both days: it comes to nothing.
    const month = { from: "2026-12-01", to: "2026-12-31" };
    expect(rows("billing.trade", month, "month")).toMatchObject([
      { sold: 0, bought: 0 },
    ]);
    const vat = rows("billing.vat", month).map(({ vat }) => vat as number);
    expect(vat).toHaveLength(4);
    expect(vat.reduce((sum, each) => sum + each, 0)).toBe(0);
  });

  test("a document cancelled on its own day, or before it, is in no report", () => {
    const { account, cancel, issue, of } = openDays();
    const ada = account("Ada");
    cancel(issue("sales_invoice", ada));
    cancel(issue("sales_invoice", ada, { date: LATER }));
    for (const day of [TODAY, LATER])
      for (const id of ["billing.trade", "billing.vat"])
        expect(of(id, day), `${id} ${day}`).toEqual([]);
  });

  test("a program's own list of how things stand is left out by its name", () => {
    const reports = [
      { id: "shop.sales" },
      { id: "shop.now" },
      { id: "shop.all" },
    ];
    const period = { key: "sold", type: "dateRange" };
    const world = {
      call: (channel: string, input: { id?: string }): never =>
        ({
          "dashboard.report.list": [{ reports }],
          "dashboard.report.get": {
            definition: input.id === "shop.all" ? {} : { filters: [period] },
          },
          "dashboard.report.page": { rows: [{ values: { sold: 1 } }] },
        })[channel] as never,
    };
    expect(pastReports(world as never, TODAY, ["shop.now"])).toEqual({
      "shop.sales": [{ sold: 1 }],
    });
  });
});
