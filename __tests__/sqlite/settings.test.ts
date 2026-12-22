import { describe, expect, it } from "vitest";
import {
  ATTACHMENT_RECORDS_CHANNEL,
  defineBookkeepingProgram,
  MODULE_LIST,
} from "@handijitcom/engine-bookkeeping-and-finance";

import { openBooks } from "../support/books";

describe("a locked period", () => {
  it("takes no line, no stock and no reversal; opening it lets them in", () => {
    const books = openBooks();
    const ali = books.account("Ali Demir");
    const tea = books.product("Çay");
    const old = books.entry(ali, 1_000, { date: "2026-11-15" });
    books.call("settings.period.lock", {
      through: "2026-11-30",
      reason: "Kasım verildi",
    });
    expect(
      books.refused("party.quickMovement", {
        account: ali.id,
        amount: 1_000,
        date: "2026-11-20",
      })
    ).toMatchObject({ code: "PERIOD_LOCKED" });
    books.entry(ali, 2_000, { date: "2026-12-01" });
    books.call("catalog.stock.enter", { product: tea.id, quantity: 10_000 });
    const [lock] = books.call<{ version: number; lockedThrough: string }[]>(
      "settings.period.list"
    );
    expect(lock).toMatchObject({ lockedThrough: "2026-11-30" });
    books.call("settings.period.lock", {
      through: "2026-12-10",
      version: lock?.version,
    });
    expect(
      books.refused("settings.period.lock", { through: "2027-01-01" })
    ).toMatchObject({ code: "INVALID" });
    const [now] = books.call<{ version: number }[]>("settings.period.list");
    books.call("settings.period.unlock", { version: now?.version });
    const { version } = books.get("party.movement", old);
    books.call("party.movement:remove", { id: old, version });
    expect(books.state(ali)).toMatchObject({ balance: 2_000 });
  });
});

describe("what a form is refused with", () => {
  it("is Turkish, whichever rule of the input it breaks", () => {
    const books = openBooks();
    const ali = books.account("Ali");
    const said = (input: object): (string | undefined)[] =>
      (
        books.refused("party.quickMovement", {
          account: ali.id,
          amount: 100,
          ...input,
        })?.fields ?? []
      ).map(({ message }) => message);
    const refusals = [
      said({ amount: 2e13 }),
      said({ amount: 0 }),
      said({ amount: "on" }),
      said({ date: "dün" }),
      said({ side: "left" }),
      said({ description: "a".repeat(2_000) }),
    ];
    for (const [message = "", ...more] of refusals) {
      expect(more).toEqual([]);
      expect(message).not.toBe("");
      expect(message).not.toMatch(/invalid|expected|too|must|input/iu);
    }
  });
});

describe("the undo", () => {
  it("takes the last change back and says when there is none", () => {
    const books = openBooks();
    expect(books.call("core.undo.peek")).toBeNull();
    expect(books.refused("core.undo", {})).toMatchObject({ code: "NOT_FOUND" });
    books.save("party.group", { name: "Toptan" });
    expect(books.call("core.undo.peek")).toMatchObject({
      label: expect.any(String),
    });
    books.call("core.undo");
    expect(books.list("party.group")).toEqual([]);
  });
});

describe("the tasks", () => {
  it("are added, done, cancelled and opened again", () => {
    const books = openBooks();
    type Task = { id: string; version: number; status: string };
    const task = books.call<Task>("reminders.task.add", {
      title: "Ali'yi ara",
      dueDate: "2026-12-23",
    });
    const change = (channel: string, version: number) =>
      books.call<Task>(`reminders.task.${channel}`, { id: task.id, version });
    expect(change("complete", 1).status).toBe("done");
    expect(change("reopen", 2).status).toBe("open");
    expect(change("cancel", 3).status).toBe("cancelled");
    expect(
      books.call("reminders.task.list", {
        status: "all",
        search: "ara",
        dueBefore: "2026-12-31",
      })
    ).toMatchObject({ total: 1 });
  });
});

describe("the attachments", () => {
  it("are kept only by a program that has them", () => {
    const { answer } = openBooks();
    expect(() => answer(ATTACHMENT_RECORDS_CHANNEL, {})).not.toThrow(/Unknown/);
    const plain = openBooks({
      program: defineBookkeepingProgram({
        id: "az",
        name: "Az",
        glyph: "program-frame",
        modules: MODULE_LIST.filter(
          (module) =>
            ![
              "attachments",
              "billing",
              "party",
              "reminders",
              "catalog",
              "cheques",
              "reconciliation",
              "accounting-export",
              "schedules",
              "treasury",
            ].includes(module)
        ),
      }),
    });
    expect(() => plain.answer(ATTACHMENT_RECORDS_CHANNEL, {})).toThrow(
      /Unknown/
    );
    expect(plain.call("dashboard.today")).toMatchObject({
      receivables: null,
      debtors: [],
      tasks: { total: 0 },
      critical: 0,
    });
  });
});
