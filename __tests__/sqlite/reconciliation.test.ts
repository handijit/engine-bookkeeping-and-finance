import { newId } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import { openBooks } from "../support/books";

type Id = { readonly id: string };
type Row = readonly (string | number | null)[];
type Line = Id & {
  readonly version: number;
  readonly description: string;
  readonly amount: number;
  readonly state: string;
};
type Offer = {
  readonly line: string;
  readonly label: string;
  readonly isSure: boolean;
  readonly target: Record<string, unknown>;
};
type Report = {
  readonly createCount: number;
  readonly updateCount: number;
  readonly errorCount: number;
  readonly rows: { readonly row: number; readonly issues: object[] }[];
};

const MAPPING = {
  date: 0,
  description: 1,
  amount: 2,
  counterparty_name: 3,
  balance: 4,
};

const openDesk = (bankValues: object = {}) => {
  const books = openBooks();
  const { call, list, save } = books;
  const bank = save("treasury.account", {
    name: "Halkbank",
    kind: "bank",
    ...bankValues,
  });
  const till = save("treasury.account", {
    name: "Merkez kasa",
    kind: "cash",
    opening_balance: 1_000_000,
  });
  const file = (rows: readonly Row[], more: object = {}) => ({
    account: bank.id,
    fileName: "aralik.xlsx",
    rows,
    mapping: MAPPING,
    firstRow: 2,
    ...more,
  });
  return {
    ...books,
    bank,
    till,
    file,
    load: (...rows: Row[]) =>
      call<{ batchId: string; report: Report }>(
        "reconciliation.file.import",
        file(rows)
      ),
    lines: (...state: string[]): Line[] =>
      list("reconciliation.line", {
        filters: { account: [bank.id], ...(state.length ? { state } : {}) },
        limit: 200,
      }) as unknown as Line[],
    lineOf: (words: string): Line =>
      (list("reconciliation.line", { search: words }) as unknown as Line[])[0]!,
    offers: () => call<Offer[]>("reconciliation.suggest", { account: bank.id }),
    match: (line: Id, target: object, more: object = {}) =>
      call<{ matched: number; unkept: number }>("reconciliation.match", {
        items: [{ line: line.id, target, ...more }],
      }),
    category: (name: string, kind = "expense") =>
      save("treasury.category", { name, kind }),
    moneyIn: (account: Id): number =>
      Number(books.get("treasury.account", account.id)["balance"]),
    balanceOf: (account: Id): number =>
      (books.state(account as never) as unknown as { balance: number }).balance,
  };
};

describe("the bank's statement", () => {
  test("more lines than one read are all offered for and answered at once", () => {
    const books = openDesk();
    const { call, category, load, match, offers } = books;
    const fees = category("Banka masrafı");
    const count = 1_205;
    load(
      // Money already in the program, wanted by the oldest line and by one of the newest.
      ["01.12.2026", "ESKI AIDAT", "-77,00", "", null],
      ...Array.from({ length: count }, (_, index): Row => [
        "03.12.2026",
        `HAVALE UCRETI ${String(index)}`,
        "-1,50",
        "",
        null,
      ]),
      ["04.12.2026", "YENI AIDAT", "-77,00", "", null]
    );
    call("treasury.quickExpense", {
      account: books.bank.id,
      category: fees.id,
      amount: 7_700,
      date: "2026-12-02",
    });
    // Two lines want it: it is nobody's for sure, however far apart they are read.
    const wanted = offers().filter(({ target }) => target.kind === "movement");
    expect(wanted).toMatchObject([{ isSure: false }]);
    match(
      books.lineOf("HAVALE UCRETI 7"),
      {
        kind: "category",
        category: fees.id,
      },
      { keep: true }
    );
    const ruled = offers().filter(({ target }) => target.kind === "category");
    expect(ruled).toHaveLength(count - 1);
    expect(
      call("reconciliation.match", {
        items: ruled.map(({ line, target }) => ({ line, target })),
      })
    ).toMatchObject({ matched: count - 1 });
    expect(
      call("reconciliation.state", { account: books.bank.id })
    ).toMatchObject({ counts: { waiting: 2, matched: count } });
  });

  // S12 of the engine document: 50 lines, 30 by a rule, 15 by hand, 5 to a category.
  test("fifty lines are all answered for, and what was learned is offered in the next file", () => {
    const books = openDesk();
    const { call, category, lineOf, lines, load, match, offers } = books;
    const fees = category("Banka masrafı");
    const power = category("Elektrik");
    const people = Array.from({ length: 15 }, (_, index) =>
      books.account(`Müşteri ${String.fromCodePoint(65 + index)}osman`, {
        opening_balance: 10_000 + index,
      })
    );
    const first: Row[] = [
      ...Array.from({ length: 30 }, (_, index): Row => [
        "10.12.2026",
        `HAVALE UCRETI ${String(index)}`,
        "-1,50",
        "",
        null,
      ]),
      ...people.map((_, index): Row => [
        "11.12.2026",
        `GELEN EFT ${String(index)}`,
        `${String(50 + index)},00`,
        `Tanınmayan ${String.fromCodePoint(65 + index)}hsan`,
        null,
      ]),
      ...Array.from({ length: 5 }, (_, index): Row => [
        "12.12.2026",
        `ELEKTRIK FATURASI ${String(index)}`,
        `-${String(200 + index)},00`,
        "",
        null,
      ]),
    ];
    expect(load(...first).report).toMatchObject({
      createCount: 50,
      updateCount: 0,
    });
    // The same file again adds nothing, and there is nothing to take back.
    const again = load(...first);
    expect(again).toMatchObject({
      batchId: "",
      report: { createCount: 0, updateCount: 50 },
    });
    expect(
      call("reconciliation.file.undo", { batchId: again.batchId })
    ).toMatchObject({ done: 0 });
    expect(lines("waiting")).toHaveLength(50);

    expect(
      match(
        lineOf("HAVALE UCRETI 0"),
        { kind: "category", category: fees.id },
        { keep: true }
      )
    ).toEqual({ matched: 1, unkept: 0 });
    const byRule = offers().filter(
      ({ target }) => target["kind"] === "category"
    );
    expect(byRule).toHaveLength(29);
    expect(byRule[0]).toMatchObject({ label: "Banka masrafı", isSure: true });
    call("reconciliation.match", {
      items: byRule.map(({ line, target }) => ({ line, target })),
    });
    lines("waiting")
      .filter(({ amount }) => amount > 0)
      .forEach((line, index) => {
        match(line, { kind: "account", account: people[index]?.id });
      });
    for (const line of lines("waiting"))
      match(line, { kind: "category", category: power.id, vatRate: 2_000 });
    expect(lines("matched")).toHaveLength(50);
    expect(
      call("reconciliation.state", { account: books.bank.id })
    ).toMatchObject({
      counts: { waiting: 0, matched: 50 },
      until: "2026-12-12",
      bank: null,
      difference: null,
    });
    // The next statement: the sender is known by name, the fee by its rule.
    load(
      ["20.12.2026", "HAVALE UCRETI 99", "-1,50", "", null],
      ["20.12.2026", "GELEN EFT", "7,00", "Tanınmayan Ahsan", null]
    );
    expect(
      offers()
        .map(({ target }) => target["kind"])
        .sort()
    ).toEqual(["account", "category"]);
  });

  test("what is wrong in the file is said by its row, and nothing is written", () => {
    const { call, file, lines, load, refused, till } = openDesk();
    const wrong = file([
      ["10.12.2026", "A", "on lira", "", null],
      ["11.12.2026", "B", "5,00", "", null],
    ]);
    expect(call<Report>("reconciliation.file.preview", wrong)).toMatchObject({
      errorCount: 1,
      createCount: 1,
      rows: [{ row: 2, action: "error", issues: [{ field: "amount" }] }],
    });
    expect(refused("reconciliation.file.import", wrong)?.code).toBe("INVALID");
    expect(
      call<Report>("reconciliation.file.preview", file([["Toplam"]]))
    ).toMatchObject({ errorCount: 1 });
    expect(
      refused("reconciliation.file.preview", file([], { mapping: { date: 0 } }))
        ?.code
    ).toBe("INVALID");
    expect(
      refused("reconciliation.file.preview", file([], { account: till.id }))
        ?.code
    ).toBe("NOT_FOUND");
    expect(lines()).toEqual([]);
    const { batchId } = load(["11.12.2026", "B", "5,00", "", null]);
    expect(call("reconciliation.file.undo", { batchId })).toMatchObject({
      done: 1,
    });
    expect(lines()).toEqual([]);
  });

  test("the bank's balance is held against the program's on the statement's last day", () => {
    const { bank, call, load } = openDesk({ opening_balance: 100_000 });
    expect(call("reconciliation.state", { account: bank.id })).toMatchObject({
      until: null,
      bank: null,
      books: null,
      difference: null,
    });
    load(["22.12.2026", "GELEN", "50,00", "", "1.050,00"]);
    expect(call("reconciliation.state", { account: bank.id })).toMatchObject({
      until: "2026-12-22",
      bank: 105_000,
      books: 100_000,
      difference: 5_000,
    });
  });
});

describe("the matching desk", () => {
  test("money the program has already is said to be the line, never written twice", () => {
    const books = openDesk();
    const { bank, call, lineOf, load, match, moneyIn, offers, refused } = books;
    const ada = books.account("Ada", { opening_balance: 100_000 });
    const collect = (amount: number, date: string): string =>
      call<Id>("billing.collect", {
        account: ada.id,
        amount,
        place: bank.id,
        method: "wire_transfer",
        date,
      }).id;
    const one = collect(30_000, "2026-12-10");
    collect(20_000, "2026-12-11");
    collect(20_000, "2026-12-14");
    load(
      ["11.12.2026", "BIR", "300,00", "", null],
      ["12.12.2026", "IKI", "200,00", "", null],
      ["12.12.2026", "UC", "999,00", "", null]
    );
    const found = offers();
    expect(found).toContainEqual({
      line: lineOf("BIR").id,
      label: "Programda var: Ada",
      isSure: true,
      target: { kind: "movement", movement: one },
    });
    // Two of the same amount: the nearest is offered, for the user to look at.
    expect(found.find(({ line }) => line === lineOf("IKI").id)?.isSure).toBe(
      false
    );
    expect(
      refused("reconciliation.match", {
        items: [
          {
            line: lineOf("UC").id,
            target: { kind: "movement", movement: one },
          },
        ],
      })
    ).toMatchObject({ code: "INVALID", fields: [{ field: "target" }] });
    // The user may point at money the two date further apart.
    expect(
      call("reconciliation.candidates", { line: lineOf("BIR").id })
    ).toEqual([{ id: one, date: "2026-12-10", words: "Ada" }]);
    match(lineOf("BIR"), { kind: "movement", movement: one });
    expect(moneyIn(bank)).toBe(70_000);
    expect(lineOf("BIR").state).toBe("matched");
    // Taken back in the program, the bank's line waits again.
    call("treasury.movement.takeBack", { id: one });
    expect(lineOf("BIR").state).toBe("waiting");
  });

  test("a document's number, a tax number and a transfer", () => {
    const books = openDesk();
    const { balanceOf, bank, call, lineOf, load, match, moneyIn, offers } =
      books;
    const { refused, till } = books;
    const ada = books.account("Ada");
    const can = books.account("Can", {
      tax_number: "1234567890",
      opening_balance: 90_000,
    });
    const start = call<object>("billing.document.start", {
      type: "sales_invoice",
      account: ada.id,
    });
    const draft = call<Id & { version: number }>("billing.document.write", {
      ...start,
      id: null,
      version: null,
      type: "sales_invoice",
      date: "2026-12-01",
      accountId: ada.id,
      lines: [
        {
          description: "Bakım",
          quantity: 10_000,
          unitPrice: 5_000_000,
          vatRate: 2_000,
        },
      ],
    });
    call("billing.invoice.issue", { id: draft.id, version: draft.version });
    const { document } = call<{
      document: { number: string; payableAmount?: number };
    }>("billing.document.view", { id: draft.id });
    load(
      ["11.12.2026", `${document.number} ODEMESI`, "600,00", "", null],
      ["12.12.2026", "VKN 1234567890", "250,00", "", null],
      ["12.12.2026", "ATM PARA CEKME", "-100,00", "", null],
      ["12.12.2026", "ATM PARA YATIRMA", "40,00", "", null]
    );
    const found = offers();
    expect(found).toContainEqual({
      line: lineOf("ODEMESI").id,
      label: `Ada · ${document.number}`,
      isSure: true,
      target: { kind: "account", account: ada.id, document: draft.id },
    });
    expect(found).toContainEqual(
      expect.objectContaining({
        line: lineOf("VKN").id,
        label: "Can",
        target: { kind: "account", account: can.id, document: null },
      })
    );
    call("reconciliation.match", {
      items: found.map(({ line, target }) => ({ line, target })),
    });
    expect([balanceOf(ada), balanceOf(can)]).toEqual([0, 65_000]);
    const before = moneyIn(till);
    match(lineOf("CEKME"), { kind: "transfer", place: till.id });
    match(lineOf("YATIRMA"), { kind: "transfer", place: till.id });
    expect(moneyIn(till)).toBe(before + 6_000);
    expect(moneyIn(bank)).toBe(60_000 + 25_000 - 6_000);

    // The match alone is taken off, or the money it wrote with it.
    const paid = lineOf("VKN");
    call("reconciliation.unmatch", { line: paid.id });
    expect(balanceOf(can)).toBe(65_000);
    const [offer] = offers();
    expect(offer).toMatchObject({ target: { kind: "movement" } });
    match(paid, offer?.target ?? {});
    call("reconciliation.unmatch", { line: paid.id, takeBack: true });
    expect(balanceOf(can)).toBe(90_000);
    expect(refused("reconciliation.unmatch", { line: paid.id })?.code).toBe(
      "WRONG_STATUS"
    );
    const wrongPlace = (place: string) =>
      refused("reconciliation.match", {
        items: [{ line: paid.id, target: { kind: "transfer", place } }],
      });
    expect(wrongPlace(bank.id)).toMatchObject({
      fields: [{ field: "target" }],
    });
    const euro = books.save("treasury.account", {
      name: "Euro",
      kind: "bank",
      currency: "EUR",
    });
    expect(wrongPlace(euro.id)?.message).toContain("Virman");
  });

  test("money the bank says came from a till that holds less is asked about", () => {
    const { bank, call, lineOf, load, moneyIn, refused, till } = openDesk();
    load(
      ["12.12.2026", "ATM PARA YATIRMA", "15.000,00", "", null],
      ["12.12.2026", "ATM PARA CEKME", "-20.000,00", "", null]
    );
    const before = moneyIn(till);
    const matching = (text: string) => ({
      items: [
        { line: lineOf(text).id, target: { kind: "transfer", place: till.id } },
      ],
    });
    expect(refused("reconciliation.match", matching("YATIRMA"))).toMatchObject({
      code: "BLOCKED",
      details: { accept: "insufficient_balance" },
    });
    // Nothing of it was written, and the line still waits.
    expect([moneyIn(till), moneyIn(bank)]).toEqual([before, 0]);
    expect(lineOf("YATIRMA").state).toBe("waiting");
    call("reconciliation.match", {
      ...matching("YATIRMA"),
      accept: ["insufficient_balance"],
    });
    expect(moneyIn(till)).toBe(before - 1_500_000);
    // What left the bank itself is the bank's own word: nothing to ask.
    call("reconciliation.match", matching("CEKME"));
    expect(moneyIn(bank)).toBe(1_500_000 - 2_000_000);
  });

  test("a line may be left out with its reason, and brought back", () => {
    const books = openDesk();
    const { call, lineOf, load, refused } = books;
    load(["12.12.2026", "BLOKE", "10,00", "", null]);
    const { id, version } = lineOf("BLOKE");
    expect(
      refused("reconciliation.ignore", { line: id, version, reason: " " })
    ).toMatchObject({ code: "INVALID" });
    call("reconciliation.ignore", {
      line: id,
      version,
      reason: "Bloke kalktı",
    });
    expect(lineOf("BLOKE")).toMatchObject({
      state: "ignored",
      ignore_reason: "Bloke kalktı",
    });
    expect(books.offers()).toEqual([]);
    call("reconciliation.restore", { line: id, version: version + 1 });
    expect(lineOf("BLOKE").state).toBe("waiting");
    const unmatched = call<{ rows: { values: object }[] }>(
      "dashboard.report.page",
      { id: "reconciliation.unmatched", request: { filters: {} } }
    ).rows;
    expect(unmatched).toMatchObject([
      { values: { account_name: "Halkbank", money_in: 1_000 } },
    ]);
    expect(books.get("reconciliation.line", id)).toMatchObject({
      description: "BLOKE",
    });
    expect(
      refused("reconciliation.line:save", { id, version: 3, note: "x" })
    ).not.toBeNull();
    expect(
      refused("reconciliation.line:remove", { id, version: 3 })
    ).toMatchObject({ code: "WRONG_STATUS" });
    expect(
      books.list("reconciliation.line", {
        filters: { date: { from: "2026-12-13", to: null } },
      })
    ).toEqual([]);
  });

  test("a foreign bank asks the rate of what it writes", () => {
    const books = openDesk({ currency: "EUR" });
    const { category, lineOf, load, match, moneyIn, refused } = books;
    const hans = books.account("Hans", { currency: "EUR" });
    const other = books.save("treasury.account", {
      name: "Euro 2",
      kind: "bank",
      currency: "EUR",
    });
    load(
      ["12.12.2026", "HANS", "100,00", "", null],
      ["12.12.2026", "UCRET", "-2,00", "", null],
      ["12.12.2026", "AKTARMA", "-3,00", "", null]
    );
    const target = { kind: "account", account: hans.id };
    expect(
      refused("reconciliation.match", {
        items: [{ line: lineOf("HANS").id, target }],
      })
    ).toMatchObject({ fields: [{ field: "rate" }] });
    const rate = { rate: 50_000_000 };
    match(lineOf("HANS"), target, rate);
    match(
      lineOf("UCRET"),
      { kind: "category", category: category("Masraf").id },
      rate
    );
    match(lineOf("AKTARMA"), { kind: "transfer", place: other.id }, rate);
    expect(moneyIn(books.bank)).toBe(9_500);
    expect(books.balanceOf(hans)).toBe(-10_000);
  });

  test("an expense the program has teaches nobody, and a rule may name a cari", () => {
    const books = openDesk();
    const { bank, call, category, lineOf, list, load, match, offers } = books;
    const { refused, save } = books;
    const rent = category("Kira");
    const ova = books.account("Ova", { kind: "supplier" });
    const euro = books.account("Hans", { currency: "EUR" });
    const { id: movement } = call<Id>("treasury.quickExpense", {
      account: bank.id,
      category: rent.id,
      amount: 5_000,
      date: "2026-12-12",
    });
    const rule = save("reconciliation.rule", {
      pattern: "ova tarim",
      party: ova.id,
    });
    save("reconciliation.rule", { pattern: "hans", party: euro.id });
    load(
      ["12.12.2026", "DUKKAN", "-50,00", "", null],
      ["12.12.2026", "OVA TARIM ODEME", "-70,00", "", null],
      ["12.12.2026", "HANS", "-71,00", "", null]
    );
    const found = offers();
    expect(found).toHaveLength(2);
    expect(found).toContainEqual(
      expect.objectContaining({
        label: "Programda var: hareket",
        target: { kind: "movement", movement },
      })
    );
    expect(found).toContainEqual(
      expect.objectContaining({ label: "Ova", line: lineOf("OVA").id })
    );
    match(lineOf("DUKKAN"), { kind: "movement", movement });
    match(lineOf("OVA"), { kind: "account", account: ova.id });
    expect(books.balanceOf(ova)).toBe(7_000);
    expect(
      refused("reconciliation.rule:save", {
        pattern: "x",
        party: ova.id,
        category: rent.id,
      })
    ).toMatchObject({ fields: [{ field: "party" }] });
    expect(books.get("reconciliation.rule", rule.id)).toMatchObject({
      target_name: "Ova",
      account_name: "",
    });
    const changed = save(
      "reconciliation.rule",
      { party: null, category: rent.id, account: bank.id, note: "Aylık" },
      rule
    );
    expect(books.get("reconciliation.rule", rule.id)).toMatchObject({
      party: null,
      category: rent.id,
      note: "Aylık",
      target_name: "Kira",
      account_name: "Halkbank",
    });
    expect(list("reconciliation.rule", { search: "aylik" })).toHaveLength(1);
    call("reconciliation.rule:remove", {
      id: rule.id,
      version: changed.version,
    });
    expect(list("reconciliation.rule")).toHaveLength(1);
    expect(refused("reconciliation.rule:get", newId())?.code).toBe("NOT_FOUND");
  });

  test("a rule outlives its cari; a person is known by the TCKN; money the program has asks no rate", () => {
    const books = openDesk({ currency: "EUR" });
    const { bank, call, category, lineOf, load, match, offers, save } = books;
    const { refused } = books;
    const gone = books.account("Giden", { currency: "EUR" });
    const rule = save("reconciliation.rule", {
      pattern: "giden",
      party: gone.id,
    });
    call("party.account:remove", { id: gone.id, version: gone.version });
    expect(books.get("reconciliation.rule", rule.id)).toMatchObject({
      target_name: "",
    });
    expect(
      refused("reconciliation.rule:save", { pattern: null, party: gone.id })
    ).not.toBeNull();
    const person = books.account("Ayşe", {
      currency: "EUR",
      tax_number: "10000000146",
    });
    const nameless = books.account("Kimliksiz", { currency: "EUR" });
    for (const each of [person, nameless])
      books.entry(each, 10_000, { rate: 50_000_000 });
    const interest = category("Faiz", "income");
    const { id: movement } = call<Id>("treasury.quickExpense", {
      account: bank.id,
      category: interest.id,
      kind: "income",
      amount: 500,
      rate: 50_000_000,
      date: "2026-12-12",
    });
    load(
      ["12.12.2026", "TCKN 10000000146", "100,00", "", null],
      ["12.12.2026", "FAIZ", "5,00", "", null],
      ["12.12.2026", "FAIZ 2", "7,00", "", null]
    );
    expect(offers()).toContainEqual(
      expect.objectContaining({
        line: lineOf("TCKN").id,
        label: person["name"],
      })
    );
    const [interestLine] = books
      .lines()
      .filter(({ description }) => description === "FAIZ");
    match(interestLine as Id, { kind: "movement", movement });
    match(
      lineOf("FAIZ 2"),
      { kind: "category", category: interest.id },
      { rate: 50_000_000 }
    );
    expect(books.moneyIn(bank)).toBe(1_200);
  });
});
