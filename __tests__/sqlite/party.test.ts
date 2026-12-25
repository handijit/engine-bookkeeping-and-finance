import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";
import { describe, expect, it } from "vitest";

import { openBooks } from "../support/books";

const TODAY = "2026-12-22";

type Statement = {
  opening: number;
  closing: number;
  rows: { id: string; label: string; debit: number; credit: number }[];
};

describe("a cari", () => {
  it("opens with what it owed or what was owed to it, once", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir", { opening_balance: 150_000 });
    const depo = books.account("Depo Gıda", {
      kind: "supplier",
      opening_payable: 90_000,
    });
    expect(books.state(ali)).toMatchObject({ balance: 150_000 });
    expect(books.state(depo)).toMatchObject({ balance: -90_000 });
    const corrected = books.save(
      "party.account",
      { opening_balance: 120_000 },
      ali
    );
    expect(corrected).toMatchObject({ balance: 120_000 });
    expect(
      books.call<Statement>("party.account.statement", { account: ali.id }).rows
    ).toMatchObject([{ label: "Devir", debit: 120_000 }]);
  });

  it("takes nothing from a file that no screen shows", () => {
    const kinds = openBooks().call<
      { kind: string; fields: { key: string }[] }[]
    >("transfer.import.kinds");
    const cari = kinds.find(({ kind }) => kind === "party.account");
    const fields = cari?.fields.map(({ key }) => key);
    expect(fields).toContain("phone");
    expect(fields).not.toContain("source");
    expect(fields).not.toContain("preferred_channel");
  });

  it("values an opening in a foreign currency by the rate typed", () => {
    const books = openBooks();
    const input = {
      kind: "customer",
      currency: "USD",
      opening_balance: 10_000,
    };
    expect(
      books.refused("party.account:save", { name: "John", ...input })
    ).toMatchObject({ code: "INVALID" });
    const john = books.account("John", { ...input, opening_rate: 42_500_000 });
    expect(john).toMatchObject({ balance: 10_000, currency: "USD" });
    expect(books.read("SELECT amount_base FROM party_movement")).toEqual([
      { amount_base: 425_000 },
    ]);
    // The rate is the save's own: the next cari does not get it.
    expect(
      books.refused("party.account:save", { name: "Jane", ...input })
    ).toMatchObject({ code: "INVALID" });
  });

  it("is found by name and phone, and lists by kind, group and debt", () => {
    const books = openBooks();
    const group = books.save("party.group", { name: "Toptan" });
    const tag = books.save("party.tag", { name: "Sadık", tone: "info" });
    const ali = books.account("Ali Demir", {
      phone: "0532 111 22 33",
      contact_group: group.id,
      tags: [tag.id],
    });
    books.account("Personel Can", { kind: "employee" });
    books.entry(ali, 5_000);
    expect(books.call("shell.search", { text: "demir" })).toMatchObject([
      { kind: "account", id: ali.id, subtitle: "Müşteri" },
    ]);
    const names = (filters: object) =>
      books.list("party.account", { filters }).map(({ name }) => name);
    expect(names({ kind: ["employee"] })).toEqual(["Personel Can"]);
    expect(names({ group: [group.id] })).toEqual(["Ali Demir"]);
    expect(names({ debtor: true })).toEqual(["Ali Demir"]);
  });

  // Each list whose rows are found by a cari's phone, asked the ways a phone is typed.
  it.each([
    "0532 555 12 34",
    "05325551234",
    "+90 532 555 12 34",
    "555 12 34",
    "1234",
    "Ali 0532 555 12 34",
  ])(
    "is found by its phone typed as %s, in every list and in Ctrl+K",
    (typed) => {
      const books = openBooks();
      const ali = books.account("Ali Demir", { phone: "0532 555 12 34" });
      const other = books.account("Veli Kaya", { phone: "0533 666 45 67" });
      for (const each of [ali, other])
        books.entry(each, 5_000, { dueDate: TODAY });
      expect(
        books.list("party.account", { search: typed }).map(({ name }) => name)
      ).toEqual(["Ali Demir"]);
      expect(
        books
          .list("schedules.due", { search: typed })
          .map((due) => due["account_name"] ?? due["name"])
      ).toEqual(["Ali Demir"]);
      expect(books.call("shell.search", { text: typed })).toMatchObject([
        { kind: "account", id: ali.id },
      ]);
    }
  );

  it("has its people", () => {
    const books = openBooks();
    const firm = books.account("Demir Ltd");
    books.save("party.person", {
      account: firm.id,
      name: "Ayşe",
      title: "Muhasebe",
    });
    expect(
      books.list("party.person", { filters: { account: [firm.id] } })
    ).toMatchObject([{ name: "Ayşe", title: "Muhasebe" }]);
  });
});

describe("the notebook (S03)", () => {
  it("keeps the balance right over ten lines and names each in the statement", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    for (let line = 1; line <= 10; line += 1)
      books.entry(ali, line * 1_000, { description: `Alışveriş ${line}` });
    books.entry(ali, 5_000, { side: "credit" });
    const statement = books.call<Statement>("party.account.statement", {
      account: ali.id,
      from: TODAY,
      to: TODAY,
    });
    expect(statement.closing).toBe(50_000);
    expect(statement.rows[0]).toMatchObject({ label: "Alışveriş 1" });
    // A line without words goes by its kind.
    expect(statement.rows.at(-1)?.label).not.toBe("");
    const oldest = books
      .list("party.movement", {
        filters: { account: [ali.id], side: ["debit"] },
        sort: { field: "date", direction: "asc" },
      })
      .map(({ open_amount }) => open_amount);
    // The oldest debts close first: 1.000 + 2.000 whole, 2.000 of the third.
    expect(oldest.slice(0, 4)).toEqual([0, 0, 1_000, 4_000]);
  });

  it("takes a line back by reversing it, never by changing it", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir", { opening_balance: 1_000 });
    const line = books.get("party.movement", books.entry(ali, 5_000));
    expect(
      books.refused("party.movement:save", {
        id: line.id,
        version: line.version,
        amount: 7_000,
      })
    ).toMatchObject({ code: "WRONG_STATUS" });
    books.call("party.movement:remove", { id: line.id, version: line.version });
    expect(books.state(ali)).toMatchObject({ balance: 1_000 });
    const [opening] = books.list("party.movement");
    expect(
      books.refused("party.movement:remove", {
        id: opening?.id,
        version: opening?.version,
      })
    ).toMatchObject({ code: "WRONG_STATUS" });
  });

  it("filters the lines by day", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    books.entry(ali, 1_000, { date: "2026-12-01" });
    books.entry(ali, 2_000, { date: "2026-12-20" });
    const amounts = (date: object) =>
      books
        .list("party.movement", { filters: { date } })
        .map(({ amount }) => amount);
    expect(amounts({ from: "2026-12-10" })).toEqual([2_000]);
    expect(amounts({ to: "2026-12-10" })).toEqual([1_000]);
  });

  it("refuses a due day before the line's day, an unknown cari and a missing rate", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    const john = books.account("John", { currency: "EUR" });
    const refused = (input: object) =>
      books.refused("party.quickMovement", {
        account: ali.id,
        amount: 1,
        ...input,
      });
    expect(refused({ due_date: "2026-12-01" })?.fields?.[0]?.field).toBe(
      "due_date"
    );
    expect(refused({ account: "yok" })?.code).toBe("NOT_FOUND");
    expect(refused({ account: john.id })?.fields?.[0]?.field).toBe("rate");
    books.entry(john, 100, { rate: 50_000_000, due_date: "2027-01-10" });
    expect(books.state(john)).toMatchObject({
      balance: 100,
      currency: "EUR",
      dueDate: "2027-01-10",
    });
    expect(
      books.refused("party.account.statement", { account: "yok" })?.code
    ).toBe("NOT_FOUND");
  });

  it("asks why a line goes over the risk limit and keeps the answer", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir", { credit_limit: 10_000 });
    expect(
      books.refused("party.quickMovement", { account: ali.id, amount: 15_000 })
    ).toMatchObject({
      code: "INVALID",
      fields: [{ field: "reason" }],
      details: { limit: 10_000, risk: 15_000 },
    });
    books.entry(ali, 15_000, { description: "Tüp", reason: "Maaşı yarın" });
    books.entry(ali, 1_000, { reason: "Son kez" });
    expect(books.list("party.movement").map((row) => row.description)).toEqual([
      "Limit aşımı: Son kez",
      "Tüp · Limit aşımı: Maaşı yarın",
    ]);
    // The reason is the company's own: the statement given to the customer leaves it out.
    const statement = JSON.stringify(
      books.call("party.account.statement", {
        account: ali.id,
        from: "2026-01-01",
        to: "2026-12-31",
      })
    );
    expect(statement).toContain("Tüp");
    expect(statement).not.toContain("Limit aşımı");
    // A payment never asks.
    books.entry(ali, 1_000, { side: "credit" });
    expect(
      books.call("party.risk.check", { account: ali.id, amount: 0 })
    ).toMatchObject({ exceeded: true });
    const report = books.call<{ rows: { values: object }[] }>(
      "dashboard.report.page",
      { id: "party.risk" }
    );
    expect(report.rows).toMatchObject([
      { values: { excess: 5_000, reason: "Son kez" } },
    ]);
  });

  it("keeps ready sentences, each shortcut once", () => {
    const books = openBooks();
    const bread = books.save("party.quick-text", {
      text: "Ekmek",
      shortcut: "EK",
      scope: "party_movement",
      side: "debit",
      default_amount: 1_500,
    });
    books.save("party.quick-text", { text: "Süt", scope: "party_movement" });
    books.save("party.quick-text", { text: "Su", scope: "party_movement" });
    expect(
      books.refused("party.quick-text:save", {
        text: "Ekler",
        shortcut: "ek",
        scope: "party_movement",
      })
    ).toMatchObject({ code: "CONFLICT" });
    expect(
      books.save("party.quick-text", { text: "Somun" }, bread)
    ).toMatchObject({
      text: "Somun",
      shortcut: "EK",
    });
    expect(
      books.list("party.quick-text", { filters: { scope: ["party_movement"] } })
    ).toHaveLength(3);
    books.call("party.quick-text:remove", { id: bread.id, version: 2 });
    expect(books.list("party.quick-text")).toHaveLength(2);
  });

  it("groups cariler", () => {
    const books = openBooks();
    const group = books.save("party.group", { name: "Esnaf" });
    expect(books.save("party.group", { name: "Çarşı" }, group)).toMatchObject({
      name: "Çarşı",
    });
    expect(books.list("party.group", { search: "car" })).toHaveLength(1);
    books.call("party.group:remove", { id: group.id, version: 2 });
    expect(books.list("party.group")).toHaveLength(0);
  });
});

describe("a payment promise (S03)", () => {
  it("opens one task on its day, and says whether it was kept", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    const veli = books.account("Veli Can");
    books.entry(ali, 50_000);
    books.entry(veli, 50_000);
    books.save("party.promise", {
      account: ali.id,
      promised_on: "2026-12-24",
      amount: 30_000,
      note: "Maaşını alınca",
    });
    books.save("party.promise", {
      account: veli.id,
      promised_on: "2026-12-24",
    });
    const scan = () => books.call("party.promise.scan");
    expect(scan()).toEqual({ opened: 0, closed: 0 });
    books.later(2);
    expect(scan()).toEqual({ opened: 2, closed: 0 });
    expect(scan()).toEqual({ opened: 0, closed: 0 });
    books.entry(veli, 20_000, { side: "credit" });
    expect(scan()).toEqual({ opened: 0, closed: 1 });
    books.later(1);
    const status = (filter: object = {}) =>
      books
        .list("party.promise", { filters: filter })
        .map((row) => [row.account_name, row.status]);
    expect(status({ account: [ali.id] })).toEqual([["Ali Demir", "broken"]]);
    expect(status({ status: ["kept"] })).toEqual([["Veli Can", "kept"]]);
    expect(
      status({ "promised-on": { from: "2026-12-25", to: "2026-12-31" } })
    ).toEqual([]);
    expect(
      books.list("party.promise", {
        search: "veli",
        sort: { field: "promised_on", direction: "desc" },
      })
    ).toHaveLength(1);
    // A task done by hand is not opened again for the same promise.
    const { items } = books.call<{ items: { id: string; version: number }[] }>(
      "reminders.task.list",
      { target: { type: "party.account", id: ali.id } }
    );
    books.call("reminders.task.complete", items[0]);
    expect(scan()).toEqual({ opened: 0, closed: 0 });
    // R05: how many were kept.
    const report = books.call<{ rows: { values: object }[] }>(
      "dashboard.report.page",
      {
        id: "party.promises",
        request: { grouping: "status" },
      }
    );
    expect(report.rows).toHaveLength(2);
  });

  it("is written for a day to come, and corrected in its place", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    expect(
      books.refused("party.promise:save", {
        account: ali.id,
        promised_on: "2026-12-01",
      })
    ).toMatchObject({ code: "INVALID" });
    const promise = books.save("party.promise", {
      account: ali.id,
      promised_on: "2026-12-30",
    });
    const correct = (input: object) =>
      books.save(
        "party.promise",
        input,
        books.get("party.promise", promise.id)
      );
    expect(correct({ amount: 25_000, note: "Maaşını alınca" })).toMatchObject({
      id: promise.id,
      promised_on: "2026-12-30",
      amount: 25_000,
      note: "Maaşını alınca",
    });
    expect(correct({ promised_on: "2027-01-01", note: null })).toMatchObject({
      promised_on: "2027-01-01",
      amount: 25_000,
      note: null,
    });
    const refused = (input: object) => {
      const { version } = books.get("party.promise", promise.id);
      return books.refused("party.promise:save", {
        id: promise.id,
        version,
        ...input,
      })?.fields?.[0]?.field;
    };
    expect(refused({ promised_on: "2026-12-01" })).toBe("promised_on");
    expect(refused({ account: books.account("Veli Can").id })).toBe("account");
    // Its day has gone: the amount is still corrected, the day is not asked again.
    books.later(20);
    expect(correct({ amount: 20_000 })).toMatchObject({
      promised_on: "2027-01-01",
      amount: 20_000,
    });
    books.call("party.promise:remove", {
      id: promise.id,
      version: books.get("party.promise", promise.id).version,
    });
    expect(books.list("party.promise")).toEqual([]);
    expect(books.answer("party.promise:get", "yok")).toMatchObject({
      ok: false,
    });
  });
});

describe("the notes of a cari", () => {
  it("are kept apart from its promises", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    const about = { account: ali.id };
    books.save("party.promise", { ...about, promised_on: "2026-12-30" });
    const note = books.call<{ id: string; version: number }>("party.note.add", {
      ...about,
      text: "Akşam arayın",
    });
    expect(books.call("party.account.notes", about)).toMatchObject([
      { text: "Akşam arayın" },
    ]);
    books.call("party.note.remove", { id: note.id, version: note.version });
    expect(books.call("party.account.notes", about)).toEqual([]);
  });
});

describe("a reconciliation letter", () => {
  it("asks about the balance of a day and keeps the answer", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir", { tax_number: "1234567890" });
    const depo = books.account("Depo", { kind: "supplier" });
    const boş = books.account("Boş");
    books.entry(ali, 12_345, { date: "2026-12-01" });
    books.entry(ali, 99_999);
    books.entry(depo, 5_000, { side: "credit" });
    const letter = books.save("party.letter", {
      account: ali.id,
      as_of: "2026-12-01",
    });
    expect(letter).toMatchObject({ balance: 12_345, response: "pending" });
    const html = (record: string) =>
      books.call<{ html: string; title: string }>("outputs.render", {
        output: "reconciliation-letter",
        record,
      });
    expect(html(letter.id).html).toContain("bize 123,45 TL borcunuz vardır");
    // The letter given is the letter kept, whatever the card says later.
    books.save(
      "party.account",
      { name: "Ali Demir A.Ş." },
      books.get("party.account", ali.id)
    );
    expect(html(letter.id).title).toBe("Mutabakat mektubu · Ali Demir");
    const of = (account: string) =>
      html(books.save("party.letter", { account, as_of: TODAY }).id).html;
    expect(of(depo.id)).toContain("bizden 50,00 TL alacağınız vardır");
    expect(of(boş.id)).toContain("borç ya da alacak bakiyesi yoktur");

    const answer = { id: letter.id, version: letter.version };
    expect(
      books.refused("party.letter.respond", {
        ...answer,
        response: "disagreed",
      })
    ).toMatchObject({ code: "INVALID" });
    expect(
      books.call("party.letter.respond", {
        ...answer,
        response: "disagreed",
        amount: 10_000,
        note: "Bir fatura eksik",
      })
    ).toMatchObject({ response: "disagreed", response_amount: 10_000 });
    expect(
      books.refused("party.letter:remove", { id: letter.id, version: 2 })
    ).toMatchObject({ code: "WRONG_STATUS" });
    expect(
      books.call("party.letter.respond", {
        id: letter.id,
        version: 2,
        response: "agreed",
      })
    ).toMatchObject({ response: "agreed", response_amount: null });
    const waiting = books.list("party.letter", {
      filters: { response: ["pending"] },
      sort: { field: "as_of", direction: "asc" },
    });
    expect(waiting).toHaveLength(2);
    books.call("party.letter:remove", {
      id: waiting[0]?.id,
      version: waiting[0]?.version,
    });
    expect(books.list("party.letter")).toHaveLength(2);
  });

  it("is never about a day to come, nor changed", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    const letter = { account: ali.id, as_of: "2027-01-01" };
    expect(books.refused("party.letter:save", letter)).toMatchObject({
      code: "INVALID",
    });
    const saved = books.save("party.letter", { ...letter, as_of: TODAY });
    expect(
      books.refused("party.letter:save", {
        id: saved.id,
        version: saved.version,
        as_of: "2026-12-01",
      })
    ).toMatchObject({ code: "WRONG_STATUS" });
    expect(
      books.refused("outputs.render", {
        output: "reconciliation-letter",
        record: "yok",
      })
    ).toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("the printouts of a cari", () => {
  it("say its statement on paper and in Excel, and its card", () => {
    const books = openBooks();
    const firm = books.account("Demir Ltd", {
      phone: "0532 111 22 33",
      address: "Sanayi Cad. 5",
      city: "Diyarbakır",
      credit_limit: 500_000,
    });
    books.save("party.person", { account: firm.id, name: "Ayşe" });
    books.entry(firm, 25_000, { description: "Çimento" });
    const print = (output: string, params?: object) =>
      books.call<{ html: string; title: string }>("outputs.render", {
        output,
        record: firm.id,
        params,
      });
    const range = { from: "2026-12-01", to: "2026-12-31" };
    expect(print("account-statement", range).html).toContain("Çimento");
    expect(print("account-statement").title).toBe("Hesap dökümü · Demir Ltd");
    expect(
      books.call("outputs.excel", {
        output: "account-statement",
        record: firm.id,
        params: range,
      })
    ).toMatchObject({ tables: [{ rows: { length: 2 } }] });
    // A cari may be a supplier: what they billed is no money paid to them.
    const words = print("account-statement", range).html;
    for (const word of ["Borç", "Alacak", "Kalan"])
      expect(words).toContain(`>${word}</th>`);
    expect(words).not.toMatch(/Ödenen|Kalan borç|Bakiye/u);
    const card = print("account-card");
    expect(card.title).toBe("Cari bilgileri · Demir Ltd");
    for (const text of [
      "Sanayi Cad. 5, Diyarbakır",
      "250,00 TL borçlu",
      "5.000,00",
      "Ayşe",
    ])
      expect(card.html).toContain(text);
    expect(
      books.call<{ html: string }>("outputs.render", {
        output: "account-card",
        record: books.account("Sade").id,
      }).html
    ).not.toContain("YETKİLİLER");
    expect(
      books.refused("outputs.render", { output: "account-card", record: "yok" })
    ).toMatchObject({ code: "NOT_FOUND" });
  });

  it("keep a customer's own words in a program of customers alone", () => {
    const books = openBooks({
      program: defineBookkeepingProgram({
        id: "dukkan",
        name: "Dukkan",
        glyph: "ledger",
        accounts: "customers",
      }),
    });
    const { html } = books.call<{ html: string }>("outputs.render", {
      output: "account-statement",
      record: books.account("Ali Demir").id,
    });
    expect(html).toContain(">Ödenen</th>");
    expect(html).toContain(">Kalan borç</th>");
  });
});

const reportOf = (books: ReturnType<typeof openBooks>, id: string) =>
  books
    .call<{ rows: { values: Record<string, unknown> }[] }>(
      "dashboard.report.page",
      { id, request: {} }
    )
    .rows.map(({ values }) => values);

describe("aging and the debtors", () => {
  it("split the debts by how late they are, both ways", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    const depo = books.account("Depo", { kind: "supplier" });
    books.entry(ali, 10_000, { date: "2026-12-12" });
    books.entry(ali, 20_000, { date: "2026-10-23" });
    books.entry(depo, 7_000, { side: "credit", date: "2026-08-01" });
    expect(books.call("party.aging", {})).toMatchObject({
      limits: [30, 60, 90],
      rows: [{ name: "Ali Demir", buckets: [10_000, 20_000, 0, 0] }],
    });
    expect(
      books.call("party.aging", {
        side: "credit",
        currency: "TRY",
        as_of: "2026-08-15",
      })
    ).toMatchObject({ rows: [{ buckets: [7_000, 0, 0, 0] }] });
    expect(
      books.call("party.account.debtors", { overdueOnly: true })
    ).toMatchObject({
      total: 1,
      rows: [{ balance: 30_000, dueDate: "2026-10-23", overdueDays: 60 }],
    });
    books.call("core.settings.save", {
      key: "party.agingLimits",
      value: [15, 45],
    });
    const page = (id: string, filters: object = {}) =>
      books.call<{ rows: { values: Record<string, unknown> }[] }>(
        "dashboard.report.page",
        { id, request: { filters } }
      ).rows;
    expect(page("party.debtors")[0]?.values).toMatchObject({
      late_1: 10_000,
      late_3: 20_000,
    });
    expect(page("party.creditors", { overdue_only: true })).toMatchObject([
      { values: { name: "Depo", balance: 7_000, late_3: 7_000 } },
    ]);
    expect(page("party.creditors")).toHaveLength(1);
    expect(
      books.refused("core.settings.save", {
        key: "party.agingLimits",
        value: [60, 30],
      })
    ).toMatchObject({ code: "INVALID" });
  });

  it("ask for no day and say what is owed today", () => {
    const books = openBooks();
    const depo = books.account("Depo", { kind: "supplier" });
    const ali = books.account("Ali Demir");
    books.entry(depo, 80_000, { side: "credit", date: "2026-11-01" });
    books.entry(depo, 60_000, { date: "2026-12-10" });
    books.entry(depo, 17_000, { side: "credit", date: "2026-12-12" });
    books.entry(ali, 100_000, { date: "2026-11-01" });
    books.entry(ali, 60_000, { side: "credit", date: "2026-12-10" });
    const page = (id: string) => reportOf(books, id);
    expect(page("party.creditors")).toMatchObject([
      { balance: 37_000, late_1: 17_000, late_2: 20_000 },
    ]);
    expect(page("party.debtors")).toMatchObject([
      { balance: 40_000, late_2: 40_000 },
    ]);
    // The day is the company's own: a month on, the same debts are older.
    books.later(31);
    expect(page("party.creditors")).toMatchObject([
      { balance: 37_000, late_1: 0, late_2: 17_000, late_3: 20_000 },
    ]);
  });

  it("say of a collection and a payment cancelled later that they were", () => {
    const books = openBooks();
    const till = books.save("treasury.account", { name: "Kasa", kind: "cash" });
    const ali = books.account("Ali Demir");
    const paid = ["collect", "pay"].map(
      (way) =>
        books.call<{ id: string }>(`billing.${way}`, {
          account: ali.id,
          amount: 5_000,
          method: "cash",
          place: till.id,
          date: TODAY,
        }).id
    );
    books.later(1);
    // The payment first: the till has nothing else to give the collection back from.
    for (const id of paid.reverse())
      books.call("treasury.movement.takeBack", { id });
    const { rows } = books.call<{ rows: { date: string; label: string }[] }>(
      "party.account.statement",
      { account: ali.id }
    );
    const said = (day: string) =>
      rows
        .filter(({ date }) => date === day)
        .map(({ label }) => label.replace(/ \S*\d$/u, ""))
        .sort();
    expect(said("2026-12-22")).toEqual(["Tahsilat", "Ödeme"]);
    expect(said("2026-12-23")).toEqual(["Tahsilat iptali", "Ödeme iptali"]);
  });

  it("keep a line deleted later on its own day, and take it off on the day it was deleted", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    const id = books.entry(ali, 10_000, { date: "2026-12-12" });
    const { version } = books.get("party.movement", id);
    books.later(2);
    books.call("party.movement:remove", { id, version });
    const closing = (to: string) =>
      books.call("party.account.statement", { account: ali.id, to });
    expect(closing("2026-12-12")).toMatchObject({ closing: 10_000 });
    expect(closing("2026-12-23")).toMatchObject({ closing: 10_000 });
    expect(closing("2026-12-24")).toMatchObject({ closing: 0 });
    expect(reportOf(books, "party.debtors")).toEqual([]);
  });

  it("write the difference of a corrected earlier debt on the day it is corrected", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir", { opening_balance: 10_000 });
    books.later(2);
    books.save(
      "party.account",
      { opening_balance: 14_000 },
      books.get("party.account", ali.id)
    );
    const closing = (to: string) =>
      books.call("party.account.statement", { account: ali.id, to });
    expect(closing("2026-12-23")).toMatchObject({ closing: 10_000 });
    expect(closing("2026-12-24")).toMatchObject({ closing: 14_000 });
    expect(reportOf(books, "party.debtors")).toMatchObject([
      { balance: 14_000 },
    ]);
  });

  it("are on the first page with what waits today", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    books.entry(ali, 10_000, { date: "2026-12-01" });
    books.product("Çay", { opening_stock: 10_000, critical: 20_000 });
    books.call("reminders.task.add", { title: "Ara", dueDate: TODAY });
    expect(books.call("dashboard.today")).toMatchObject({
      today: TODAY,
      debtors: { total: 1, rows: [{ name: "Ali Demir", overdueDays: 21 }] },
      tasks: { total: 1 },
      critical: 1,
    });
  });
});

describe("bringing cariler in (S14)", () => {
  const mapping = { name: 0, kind: 1, phone: 2, opening_balance: 3 };
  it("writes them with their opening debt and takes the batch back whole", () => {
    const books = openBooks();
    const request = {
      fileName: "cariler.xlsx",
      rows: [
        ["Ali Demir", "Müşteri", "0532 111 22 33", 1500],
        ["Veli Can", "Müşteri", "", 0],
        ["Depo Gıda", "Tedarikçi", "", null],
      ],
      mapping,
    };
    expect(books.call("party.account:import-preview", request)).toMatchObject({
      createCount: 3,
      errorCount: 0,
    });
    const { batchId } = books.call<{ batchId: number }>(
      "party.account:import-commit",
      request
    );
    expect(
      books.list("party.account").map(({ balance, name }) => [name, balance])
    ).toEqual([
      ["Ali Demir", 150_000],
      ["Depo Gıda", 0],
      ["Veli Can", 0],
    ]);
    books.answer("party.account:import-undo", batchId);
    expect(books.list("party.account")).toEqual([]);
    expect(
      books.read("SELECT SUM(debit - credit) AS left FROM party_balance")
    ).toEqual([{ left: 0 }]);
  });

  it("knows the cari a file brings again by its phone and its tax number", () => {
    const books = openBooks();
    books.account("Ali Demir", {
      phone: "0532 111 22 33",
      tax_number: "1234567890",
    });
    const candidates = (...row: string[]) =>
      books
        .call<{
          rows: { candidates: { title: string; fields: string[] }[] }[];
        }>("party.account:import-preview", {
          fileName: "cariler.xlsx",
          rows: [row, ["Yeni Cari", "0533 444 55 66", "9876543217"]],
          mapping: { name: 0, phone: 1, tax_number: 2 },
        })
        .rows.map((line) =>
          line.candidates.map(({ fields, title }) => [title, ...fields])
        );
    expect(candidates("Ali D.", "5321112233", "")).toEqual([
      [["Ali Demir", "phone"]],
      [],
    ]);
    expect(candidates("Ali D.", "", "1234567890")).toEqual([
      [["Ali Demir", "tax_number"]],
      [],
    ]);
  });

  it("writes the lines of a notebook and takes them back", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    const { batchId } = books.call<{ batchId: number }>(
      "party.movement:import-commit",
      {
        fileName: "hareketler.xlsx",
        rows: [
          ["Ali Demir", "2026-12-01", "Borç", 100, "Un"],
          ["Ali Demir", "2026-12-05", "Alacak", 40, ""],
        ],
        mapping: { account: 0, date: 1, side: 2, amount: 3, description: 4 },
      }
    );
    expect(books.state(ali)).toMatchObject({ balance: 6_000 });
    books.answer("party.movement:import-undo", batchId);
    expect(books.state(ali)).toMatchObject({ balance: 0 });
    expect(books.list("party.movement")).toEqual([]);
  });
});
