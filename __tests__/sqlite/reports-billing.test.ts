import { describe, expect, test } from "vitest";

import { openBooks } from "../support/books";

const TODAY = "2026-12-22";

const openReports = () => {
  const books = openBooks();
  const { call } = books;
  const issue = (
    type: string,
    account: { id: string },
    input: object = {}
  ): string => {
    const written = call<{ id: string }>("billing.document.write", {
      type,
      date: TODAY,
      accountId: account.id,
      ...input,
    });
    call("billing.invoice.issue", written);
    return written.id;
  };
  const issueDraft = ({ id }: { id: string }): void => {
    const { document } = call<{ document: { version: number } }>(
      "billing.document.view",
      { id }
    );
    call("billing.invoice.issue", { id, version: document.version });
  };
  const report = (id: string, request: object = {}) =>
    call<{ rows: { values: Record<string, unknown> }[] }>(
      "dashboard.report.page",
      { id, request }
    ).rows.map(({ values }) => values);
  return { ...books, issue, issueDraft, report };
};
const line = (description: string, unitPrice: number, more: object = {}) => ({
  description,
  quantity: 20_000,
  unitCode: "KGM",
  unitPrice,
  vatRate: 2_000,
  ...more,
});

describe("the reports of the documents", () => {
  test("what is sold and bought, a return off its own side, a cancelled one left out", () => {
    const books = openReports();
    const { call, issue, issueDraft, report } = books;
    const [ada, ova] = [books.account("Ada"), books.account("Ova")];
    const sale = issue("sales_invoice", ada, {
      lines: [line("Pirinç", 1_000_000), line("Bulgur", 500_000)],
    });
    const gone = issue("sales_invoice", ada, {
      lines: [line("Pirinç", 9_000_000)],
    });
    call("billing.document.cancel", { id: gone, reason: "Yanlış cari" });
    issue("purchase_invoice", ova, {
      externalRef: "OVA-7",
      lines: [line("Pirinç", 400_000)],
    });
    const euro = books.account("Euro", { currency: "EUR" });
    issue("sales_invoice", euro, {
      currency: "EUR",
      rate: 50_000_000,
      lines: [line("Bulgur", 100_000)],
    });
    const back = call<{ id: string }>("billing.invoice.return", { id: sale });
    issueDraft(back);
    expect(report("billing.trade", { grouping: "month" })).toMatchObject([
      { month: "12.2026", sold: 100_000, bought: 8_000 },
    ]);
    const items = report("billing.trade", { grouping: "item" });
    expect(items).toContainEqual(
      expect.objectContaining({
        item_name: "Bulgur",
        unit_name: "kg",
        quantity: 20_000,
        sold: 100_000,
      })
    );
    expect(
      report("billing.trade", { grouping: null, filters: { search: "ova-7" } })
    ).toMatchObject([{ number: "OVA-7", bought: 8_000, sold: 0 }]);
  });

  test("VAT by month, document, rate and withholding, the expenses' own VAT with it", () => {
    const books = openReports();
    const { issue, report } = books;
    const ada = books.account("Ada");
    issue("sales_invoice", ada, {
      lines: [
        line("Pirinç", 1_000_000, { vatRate: 100 }),
        line("Taşıma", 1_000_000, { withholding: { code: "624" } }),
      ],
    });
    const till = books.save("treasury.account", {
      name: "Kasa",
      kind: "cash",
      opening_balance: 100_000,
    });
    const fuel = books.save("treasury.category", {
      name: "Yakıt",
      kind: "expense",
    });
    books.call("treasury.quickExpense", {
      account: till.id,
      category: fuel.id,
      amount: 12_000,
      vat_rate: 2_000,
    });
    const rows = report("billing.vat", { grouping: "month" });
    expect(rows).toHaveLength(3);
    expect(rows).toContainEqual(
      expect.objectContaining({
        type_name: "Satış faturası",
        vat_rate: 100,
        withholding: "",
        base: 20_000,
        vat: 200,
        net_vat: 200,
      })
    );
    expect(rows).toContainEqual(
      expect.objectContaining({
        withholding: "2/10 (624)",
        vat: 4_000,
        withheld: 800,
        net_vat: 3_200,
      })
    );
    expect(rows).toContainEqual(
      expect.objectContaining({
        type_name: "Gider fişi",
        base: 10_000,
        vat: 2_000,
      })
    );
  });

  test("a dispatch waits for its invoice until it is made", () => {
    const books = openReports();
    const { call, issue, issueDraft, report } = books;
    const id = issue("sales_dispatch", books.account("Ada"), {
      date: "2026-12-10",
      lines: [line("Pirinç", 1_000_000)],
    });
    expect(report("billing.unbilled")).toMatchObject([
      { last_day: "2026-12-17", late_days: 5, amount: 24_000 },
    ]);
    const bill = call<{ id: string }>("billing.document.convert", {
      ids: [id],
    });
    issueDraft(bill);
    expect(report("billing.unbilled")).toEqual([]);
  });

  test("a day's summary: the papers, the money, and what the till held after it", () => {
    const books = openReports();
    const { call, issue, report } = books;
    const ada = books.account("Ada");
    const id = issue("sales_invoice", ada, {
      lines: [line("Pirinç", 1_000_000)],
    });
    call("billing.collect", { account: ada.id, amount: 10_000, document: id });
    expect(report("dashboard.daily")).toMatchObject([
      { day: TODAY, sold: 24_000, collected: 10_000, bought: 0, till: 10_000 },
    ]);
  });

  test("a period's days say what they say in the whole history, the till's money from before it too", () => {
    const books = openReports();
    const { call, issue, report, save } = books;
    const ada = books.account("Ada");
    const cash = save("treasury.account", {
      name: "Şube kasası",
      kind: "cash",
      opening_balance: 50_000,
    });
    const rent = save("treasury.category", { name: "Kira" });
    for (const day of ["05", "09", "14", "20"]) {
      const date = `2026-12-${day}`;
      const id = issue("sales_invoice", ada, {
        date,
        lines: [line("Pirinç", Number(day) * 100_000)],
      });
      if (day === "09")
        call("billing.document.cancel", {
          id,
          date: "2026-12-14",
          reason: "Yanlış cari",
        });
      call("billing.collect", {
        account: ada.id,
        amount: Number(day) * 100,
        method: "cash",
        place: cash.id,
        date,
      });
      call("treasury.quickExpense", {
        account: cash.id,
        category: rent.id,
        amount: 70,
        date,
      });
    }
    const all = report("dashboard.daily");
    expect(all.length).toBeGreaterThan(4);
    for (const [from, to] of [
      [null, null],
      [null, "2026-12-09"],
      ["2026-12-05", "2026-12-05"],
      ["2026-12-06", "2026-12-14"],
      ["2026-12-14", null],
      ["2026-12-15", "2026-12-31"],
    ] as const)
      expect(
        report("dashboard.daily", { filters: { period: { from, to } } })
      ).toEqual(
        all.filter(
          ({ day }) =>
            String(day) >= (from ?? "") && String(day) <= (to ?? "9999")
        )
      );
  });
});
