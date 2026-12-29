import { openItemsOnSql } from "@handijitcom/domain-party";
import { defineSector } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  defineBookkeepingProgram,
  MENU_ITEMS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { BookkeepingPoints } from "@handijitcom/engine-bookkeeping-and-finance";
import type {
  BillingFaces,
  BookkeepingWorld,
} from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { describe, expect, test } from "vitest";
import { z } from "zod";

import { readJournal } from "../../lib/sqlite/journal";
import { openBooks } from "../support/books";
import { agingGaps } from "../support/equalities";
import { addOldDebts } from "../support/copies";

/** A sector that sells an invoice on instalments, as an instalment shop's program does. */
const SHOP = defineBookkeepingProgram({
  id: "dukkan",
  name: "Dükkân",
  glyph: "program-frame",
  menu: ["today", "sale", "accounts", "dues", "documents", "reports"],
  sector: defineSector<never, BookkeepingPoints>({
    id: "dukkan",
    label: "Dükkân",
    points: {
      menu: [{ id: "sale", label: "Satış" }],
      operations: [
        { id: "dukkan.sell", access: "write" },
        { id: "dukkan.change", access: "write" },
        { id: "dukkan.invoice", access: "write" },
        { id: "dukkan.cancel", access: "write" },
      ],
      outputs: [{ id: "contract", label: "Sözleşme" }],
      defaults: [{ id: "dukkan.count", value: 10 }],
    },
  }),
});

const sellInput = z.object({
  account: z.string(),
  total: z.number(),
  downPayment: z.number().default(0),
  count: z.number().default(10),
  isStopped: z.boolean().default(false),
  isLost: z.boolean().default(false),
  /** Whether the sale is a record of the sector's own, which stands without its invoice. */
  stands: z.boolean().default(false),
  item: z.string().nullable().default(null),
});

const openShop = () => {
  const inside: {
    world?: BookkeepingWorld;
  } = {};
  const moves: [string, string][] = [];
  const undone: string[] = [];
  const standing = new Set<string>();
  const operations = (
    world: BookkeepingWorld,
    {
      call,
      cancelSaleWithin,
      issueWithin,
      moneyWithin,
      reissueWithin,
    }: BillingFaces & {
      readonly call: <T>(channel: string, input?: unknown) => T;
    }
  ): OperationTable => {
    inside.world = world;
    world.registry.contactMoves.push((from, to) => moves.push([from, to]));
    world.registry.takenBack.push((movement) => undone.push(movement));
    world.registry.standingSales.push((invoice) => standing.has(invoice));
    world.registry.waiting.push(() => [
      {
        id: "1",
        title: "Bekleyen",
        meta: "",
        status: "Eksik",
        tone: "warning",
        open: { screen: "sale" },
      },
    ]);
    return operationTable(world.operations, "dukkan", {
      "dukkan.sell": operation({
        input: sellInput,
        write: true,
        run: ({
          account,
          count,
          downPayment,
          isLost,
          isStopped,
          item,
          stands,
          total,
        }) => {
          const date = world.clock.today();
          const draft = call<{ id: string; version: number }>(
            "billing.document.write",
            {
              type: "sales_invoice",
              date,
              accountId: account,
              pricesIncludeVat: true,
              lines: [
                {
                  item:
                    item === null
                      ? null
                      : { type: "product.variant", id: item },
                  description: "Koltuk",
                  quantity: 10_000,
                  unitCode: "C62",
                  unitPrice: total * 100,
                  vatRate: 2_000,
                },
              ],
            }
          );
          const { document, plan } = issueWithin({
            ...draft,
            plan: {
              downPayment: downPayment as never,
              count,
              firstDue: "2027-01-22",
            },
          });
          if (stands) standing.add(document.id);
          if (downPayment > 0)
            moneyWithin({
              way: "in",
              account,
              amount: downPayment,
              date,
              method: "cash",
              document: document.id,
            });
          // What fails after everything is written takes everything back.
          if (isLost) call("dukkan.none");
          if (isStopped)
            call("billing.document.cancel", {
              id: "yok",
              reason: "Yok",
            });
          return { document: document.id, plan: plan?.id };
        },
      }),
      "dukkan.invoice": operation({
        input: z.object({ document: z.string() }),
        write: true,
        run: ({ document }) => {
          const { id } = reissueWithin(document);
          standing.add(id);
          return { id };
        },
      }),
      "dukkan.cancel": operation({
        input: z.object({ document: z.string() }),
        write: true,
        run: ({ document: id }) => {
          cancelSaleWithin({ id, reason: "Vazgeçti" });
          return {};
        },
      }),
      "dukkan.change": operation({
        input: z.object({ plan: z.string(), difference: z.number() }),
        write: true,
        run: ({ difference, plan }) => {
          const { version } = world.billingSchedule.getPlan(plan as never);
          world.billingSchedule.changePlan({
            planId: plan as never,
            version,
            date: world.clock.today(),
            reason: "Müşteri istedi",
            count: 1,
            firstDue: "2027-02-01",
            difference,
          });
          return {};
        },
      }),
    });
  };
  const books = openBooks({ program: SHOP, sector: { operations } });
  const ada = books.account("Ada");
  const sell = (input: object = {}) =>
    books.call<{ document: string; plan: string }>("dukkan.sell", {
      account: ada.id,
      total: 2_800_000,
      downPayment: 400_000,
      ...input,
    });
  const dues = () => books.list("schedules.due", { limit: 50 });
  /** The books of a month: what each voucher moves, by its kind of source. */
  const journal = (from: string, to: string) =>
    readJournal((inside.world as BookkeepingWorld).read, { from, to }).map(
      ({ legs }) =>
        Object.fromEntries(
          legs.map(({ amount, source }) => [
            `${source.type}:${source.type === "treasury_account" ? "" : source.code}`,
            amount,
          ])
        )
    );
  return {
    ...books,
    db: () => (inside.world as BookkeepingWorld).data.db,
    ada,
    sell,
    undone,
    dues,
    journal,
    moves,
  };
};

describe("an invoice paid by a plan", () => {
  test("its debt stands line by line, each on its own day", () => {
    const { ada, call, dues, get, sell, state } = openShop();
    const { document } = sell();
    expect(dues()).toHaveLength(10);
    expect(dues()[0]).toMatchObject({
      kind: "invoice",
      document,
      due_date: "2027-01-22",
      open_amount: 240_000,
    });
    expect(String(dues()[2]?.["reference"])).toContain("3. taksit");
    expect(get("billing.document", document)).toMatchObject({
      state: "partial",
      open_amount: 2_400_000,
      due_date: "2027-01-22",
    });
    expect(call("billing.document.view", { id: document })).toMatchObject({
      openAmount: 2_400_000,
      payments: [{ amount: 400_000 }],
    });
    expect(state(ada)).toMatchObject({ balance: 2_400_000 });
  });

  test("only the lines past their day are late, on every screen that says so", () => {
    const { ada, call, dues, later, sell, state } = openShop();
    sell();
    later(63);
    // Ten of 2.400,00 TL: January's and February's are past, eight are to come.
    const late = {
      balance: 2_400_000,
      dueDate: "2027-01-22",
      overdueAmount: 480_000,
    };
    expect(dues().filter((due) => due["state"] === "overdue")).toHaveLength(2);
    expect(state(ada)).toMatchObject({
      ...late,
      receivable: { notDue: 1_920_000, total: 2_400_000 },
    });
    expect(call("party.account.debtors", {})).toMatchObject({ rows: [late] });
    expect(call("dashboard.today")).toMatchObject({
      debtors: { rows: [late] },
      dues: { receivable: { overdue: 480_000 } },
    });
    expect(
      call("dashboard.report.page", { id: "party.debtors", request: {} })
    ).toMatchObject({
      rows: [{ values: { balance: 2_400_000, not_due: 1_920_000 } }],
    });
  });

  test("money for the invoice closes its first lines, not an older debt", () => {
    const { ada, call, dues, entry, get, later, list, sell } = openShop();
    const { document } = sell();
    later(1);
    entry(ada, 100_000, { date: "2026-12-01" });
    call("billing.collect", { account: ada.id, amount: 300_000, document });
    expect(
      dues()
        .filter((due) => due["document"] === document)
        .slice(0, 2)
        .map(({ due_date: day, open_amount: open }) => [day, open])
    ).toEqual([
      ["2027-02-22", 180_000],
      ["2027-03-22", 240_000],
    ]);
    later(62);
    expect(get("billing.document", document)["state"]).toBe("overdue");
    expect(
      list("billing.document", { filters: { state: ["overdue"] } })
    ).toHaveLength(1);
    call("billing.collect", { account: ada.id, amount: 2_100_000, document });
    expect(get("billing.document", document)["state"]).toBe("paid");
  });

  test("it is listed by its lines, in a small book as in one with many debts", () => {
    const { account, call, db, later, list, sell } = openShop();
    const { document } = sell();
    const bora = account("Bora");
    const closed = sell({ account: bora.id, downPayment: 0 });
    call("billing.collect", {
      account: bora.id,
      amount: 2_800_000,
      document: closed.document,
    });
    const listed = (state: string[], search = ""): string[] =>
      list("billing.document", { filters: { state }, search }).map(
        ({ id }) => id
      );
    const total = (state: string[]): number =>
      call<{ total: number }>("billing.document:list", { filters: { state } })
        .total;
    const unpaid = ["open", "partial", "overdue"];
    const check = (late: string[]): void => {
      expect(listed(unpaid)).toEqual([document]);
      expect(listed(["overdue"])).toEqual(late);
      expect(listed(["paid"])).toEqual([closed.document]);
      // One invoice, however many of its lines are open.
      expect(total(unpaid)).toBe(1);
      expect(total(["overdue"])).toBe(late.length);
    };
    check([]);
    addOldDebts(db());
    check([]);
    later(62);
    check([document]);
  });

  test("Vadeler finds its lines by the invoice's number", () => {
    const { get, list, sell } = openShop();
    const { document } = sell();
    const number = String(get("billing.document", document)["number"]);
    const found = (search: string) =>
      list("schedules.due", { search, limit: 50 }).length;
    expect(found(number)).toBe(10);
    expect(found("Z99999")).toBe(0);
  });

  test("the books see the invoice whole, and only what a change took off", () => {
    const { call, journal, later, sell } = openShop();
    const { plan } = sell();
    const sale = {
      "party_kind:customer": 2_800_000,
      "document_type:sales_invoice": -2_333_333,
      "vat_rate:2000": -466_667,
    };
    expect(journal("2026-12-01", "2026-12-31")).toEqual([
      sale,
      { "treasury_account:": 400_000, "party_kind:customer": -400_000 },
    ]);
    later(20);
    call("dukkan.change", { plan, difference: 0 });
    expect(journal("2027-01-01", "2027-01-31")).toEqual([]);
    call("dukkan.change", { plan, difference: -100_000 });
    expect(journal("2027-01-01", "2027-01-31")).toEqual([
      { "party_kind:customer": -100_000, "other:discount_given": 100_000 },
    ]);
    expect(journal("2026-12-01", "2026-12-31")[0]).toEqual(sale);
    later(31);
    call("dukkan.change", { plan, difference: 50_000 });
    expect(journal("2027-02-01", "2027-02-28")).toHaveLength(1);
  });

  test("a change of its plan is written today: the days before keep their lines and their debt", () => {
    const { ada, call, later, read, sell } = openShop();
    type Statement = {
      readonly closing: number;
      readonly rows: readonly { date: string; label: string }[];
    };
    const until = (to: string): Statement =>
      call("party.account.statement", { account: ada.id, to });
    const open = (day: string) =>
      read(
        `SELECT due_date, open_amount FROM ${openItemsOnSql("?")}
          WHERE account_id = ? ORDER BY due_date, open_amount`,
        day,
        ada.id
      );
    const { plan } = sell();
    const [first, before] = ["2026-12-22", "2027-01-10"] as const;
    const stood = [until(first).closing, open(first), open(before)];
    const lines = until(before).rows.map(({ label }) => label);
    expect(stood[0]).toBe(2_400_000);
    later(20);
    call("dukkan.change", { plan, difference: -100_000 });
    expect([until(first).closing, open(first), open(before)]).toEqual(stood);
    expect(until(before)).toMatchObject({ closing: 2_400_000 });
    expect(until(before).rows.map(({ label }) => label)).toEqual(lines);
    // Every line taken back and the one written in their place are of the day of the change.
    const today = until("2027-01-11");
    expect(today.closing).toBe(2_300_000);
    const written = today.rows.slice(lines.length);
    expect(new Set(written.map(({ date }) => date))).toEqual(
      new Set(["2027-01-11"])
    );
    expect(
      written.filter(({ label }) => label.endsWith("(iptal)"))
    ).toHaveLength(10);
    expect(open("2027-01-11")).toEqual([
      { due_date: "2027-02-01", open_amount: 2_300_000 },
    ]);
  });

  test("its return closes its own lines, not an older debt", () => {
    const { ada, call, dues, entry, get, later, sell, state } = openShop();
    later(1);
    entry(ada, 100_000, { date: "2026-12-01" });
    const { document } = sell();
    const back = call<{ id: string }>("billing.invoice.return", {
      id: document,
    });
    call("billing.invoice.issue", { id: back.id, version: 1 });
    // What was paid of it goes to the older debt; the rest stays the customer's.
    expect(get("billing.document", document)["state"]).toBe("returned");
    expect(dues()).toEqual([]);
    expect(state(ada)).toMatchObject({ balance: -300_000 });
  });

  /** Takes an invoice back whole. */
  const takeAllBack = (
    { call }: ReturnType<typeof openShop>,
    id: string
  ): void => {
    const back = call<{ id: string }>("billing.invoice.return", { id });
    call("billing.invoice.issue", { id: back.id, version: 1 });
  };

  test("a return takes back what a change of its plan took off", () => {
    const shop = openShop();
    const { ada, call, journal, later, sell, state } = shop;
    const { document, plan } = sell();
    call("dukkan.change", { plan, difference: -100_000 });
    call("billing.collect", { account: ada.id, amount: 2_300_000, document });
    expect(state(ada)).toMatchObject({ balance: 0 });
    later(20);
    takeAllBack(shop, document);
    // 400.000 on the day, 2.300.000 after it: what was paid, not what was written.
    expect(state(ada)).toMatchObject({ balance: -2_700_000 });
    expect(journal("2027-01-01", "2027-01-31")).toContainEqual({
      "party_kind:customer": 100_000,
      "other:discount_given": -100_000,
    });
  });

  test("a payment taken back after the return takes only its own discount", () => {
    const shop = openShop();
    const { ada, call, sell, state } = shop;
    call("schedules.rule.save", {
      version: null,
      earlyPct: 1_000,
      earlyMinDays: 1,
      latePct: 0,
      graceDays: 0,
    });
    const { document } = sell({ downPayment: 0 });
    const pay = () =>
      call<{ id: string }>("billing.collect", {
        account: ada.id,
        amount: 252_000,
        document,
        discount: true,
      }).id;
    pay();
    const second = pay();
    takeAllBack(shop, document);
    expect(state(ada)).toMatchObject({ balance: -504_000 });
    call("treasury.movement.takeBack", { id: second });
    expect(state(ada)).toMatchObject({ balance: -252_000 });
  });

  test("a payment is taken back after the month of the return is closed", () => {
    const shop = openShop();
    const { ada, call, later, read, sell, state } = shop;
    call("schedules.rule.save", {
      version: null,
      earlyPct: 1_000,
      earlyMinDays: 1,
      latePct: 0,
      graceDays: 0,
    });
    const { document } = sell({ downPayment: 0 });
    const pay = () =>
      call<{ id: string }>("billing.collect", {
        account: ada.id,
        amount: 252_000,
        document,
        discount: true,
      }).id;
    pay();
    const second = pay();
    takeAllBack(shop, document);
    later(20);
    call("settings.period.lock", { through: "2026-12-31" });
    call("treasury.movement.takeBack", { id: second });
    expect(state(ada)).toMatchObject({ balance: -252_000 });
    // The closed month keeps what it said; what changed is written on the day it changed.
    expect(
      read<{ amount: number; date: string; side: string }>(
        `SELECT amount, date, side FROM party_movement
          WHERE source_type = 'bookkeeping.discount_return' OR reversal_of IN (SELECT id
            FROM party_movement WHERE source_type = 'bookkeeping.discount_return')
          ORDER BY created_at, id`
      )
    ).toEqual([
      { amount: 56_000, date: "2026-12-22", side: "debit" },
      { amount: 56_000, date: "2027-01-11", side: "credit" },
      { amount: 28_000, date: "2027-01-11", side: "debit" },
    ]);
  });

  test("an early paid instalment is taken back after its month is closed", () => {
    const { ada, call, later, sell, state } = openShop();
    call("schedules.rule.save", {
      version: null,
      earlyPct: 1_000,
      earlyMinDays: 1,
      latePct: 0,
      graceDays: 0,
    });
    const { document } = sell({ downPayment: 0 });
    const { id } = call<{ id: string }>("billing.collect", {
      account: ada.id,
      amount: 252_000,
      document,
      discount: true,
    });
    later(20);
    call("settings.period.lock", { through: "2026-12-31" });
    call("treasury.movement.takeBack", { id });
    expect(state(ada)).toMatchObject({ balance: 2_800_000 });
  });

  test("Vadeler and the aging reports say the same of its lines", () => {
    const books = openShop();
    books.sell();
    expect(agingGaps(books)).toEqual([]);
    // Two of its lines are late, the rest wait for their days.
    books.later(70);
    expect(agingGaps(books)).toEqual([]);
    expect(
      books.dues().filter(({ days_late: late }) => Number(late) > 0)
    ).toHaveLength(2);
  });

  test("a return of a part of it closes its first lines, not all of them", () => {
    const { ada, call, dues, sell } = openShop();
    const { document } = sell({ downPayment: 0 });
    const { id } = call<{ id: string }>("billing.invoice.return", {
      id: document,
    });
    const { document: draft } = call<{
      document: {
        version: number;
        date: string;
        lines: { id: string; sourceLineId: string }[];
      };
    }>("billing.document.view", { id });
    const less = call<{ version: number }>("billing.document.write", {
      id,
      version: draft.version,
      type: "sales_return",
      date: draft.date,
      accountId: ada.id,
      pricesIncludeVat: true,
      lines: [
        {
          id: draft.lines[0]?.id,
          sourceLineId: draft.lines[0]?.sourceLineId,
          description: "Koltuk",
          quantity: 1_500,
          unitCode: "C62",
          unitPrice: 280_000_000,
          vatRate: 2_000,
        },
      ],
    });
    call("billing.invoice.issue", { id, version: less.version });
    expect(
      dues()
        .slice(0, 2)
        .map(({ open_amount: open }) => open)
    ).toEqual([140_000, 280_000]);
    expect(dues()).toHaveLength(9);
  });

  test("it is printed with its own debt, not what the customer owed before it", () => {
    const { ada, call, entry, sell } = openShop();
    entry(ada, 100_000);
    const { document } = sell({ downPayment: 0 });
    const { html } = call<{ html: string }>("outputs.render", {
      output: "invoice",
      record: document,
    });
    expect(html).toContain("Kalan");
    expect(html).not.toMatch(/borcunuz|borçlu/u);
  });

  test("a collection taken back is told to the sector", () => {
    const { ada, call, sell, undone } = openShop();
    sell({ downPayment: 0 });
    const { id } = call<{ id: string }>("billing.collect", {
      account: ada.id,
      amount: 100_000,
      method: "cash",
    });
    expect(undone).toEqual([]);
    call("treasury.movement.takeBack", { id });
    expect(undone).toEqual([id]);
  });

  test("it is cancelled with its plan while nothing is paid", () => {
    const { ada, call, dues, journal, later, refused, sell, state } =
      openShop();
    const paid = sell();
    expect(
      refused("billing.document.cancel", {
        id: paid.document,
        reason: "Vazgeçti",
      })?.code
    ).toBe("WRONG_STATUS");
    const { document } = sell({ downPayment: 0, total: 1_000_000 });
    call("billing.document.cancel", { id: document, reason: "Vazgeçti" });
    expect(dues()).toHaveLength(10);
    expect(state(ada)).toMatchObject({ balance: 2_400_000 });
    expect(journal("2026-12-01", "2026-12-31")).toHaveLength(2);
    const late = sell({ downPayment: 0, total: 1_000_000 });
    later(20);
    call("billing.document.cancel", { id: late.document, reason: "Vazgeçti" });
    expect(journal("2027-01-01", "2027-01-31")).toMatchObject([
      { "party_kind:customer": -1_000_000 },
    ]);
  });
});

describe("a sale that stands without its invoice", () => {
  const cancelled = (input: object = {}) => {
    const shop = openShop();
    shop.product("Koltuk");
    const [goods] = shop.call<[{ variant: string }]>("billing.goods.find", {
      search: "Koltuk",
    });
    const { document, plan } = shop.sell({
      stands: true,
      item: goods.variant,
      ...input,
    });
    const onHand = () =>
      shop.read<{ left: number }>(
        "SELECT COALESCE(SUM(direction * quantity), 0) AS left FROM stock_movement WHERE variant_id = ?",
        goods.variant
      )[0]?.left;
    const cancel = (id = document) =>
      shop.call("billing.document.cancel", { id, reason: "Unvan yanlış" });
    return { ...shop, document, plan, onHand, cancel };
  };
  const SALE = {
    "party_kind:customer": 2_800_000,
    "document_type:sales_invoice": -2_333_333,
    "vat_rate:2000": -466_667,
  };

  test("its invoice is cancelled alone: debt, days, payments and goods stay", () => {
    const { ada, call, cancel, document, dues, get, list, onHand, state } =
      cancelled();
    const before = { dues: dues(), state: state(ada), onHand: onHand() };
    expect(call("billing.document.view", { id: document })).toMatchObject({
      keepsSale: true,
    });
    cancel();
    expect({ dues: dues(), state: state(ada), onHand: onHand() }).toEqual(
      before
    );
    expect(before.onHand).toBe(-10_000);
    expect(get("billing.document", document)).toMatchObject({
      state: "cancelled",
      open_amount: 0,
    });
    expect(call("billing.document.view", { id: document })).toMatchObject({
      keepsSale: false,
    });
    expect(
      list("billing.document", { filters: { state: ["open", "partial"] } })
    ).toEqual([]);
    // Money for the sale still closes its own days.
    call("billing.collect", { account: ada.id, amount: 240_000, document });
    expect(dues()).toHaveLength(9);
  });

  test("it is invoiced again, and neither its debt nor its goods are written twice", () => {
    const { ada, call, cancel, document, dues, get, onHand, refused, state } =
      cancelled();
    expect(refused("dukkan.invoice", { document })?.code).toBe("WRONG_STATUS");
    expect(refused("dukkan.invoice", { document: "yok" })?.code).toBe(
      "NOT_FOUND"
    );
    cancel();
    const { id } = call<{ id: string }>("dukkan.invoice", { document });
    expect(state(ada)).toMatchObject({ balance: 2_400_000 });
    expect(onHand()).toBe(-10_000);
    expect(dues()).toHaveLength(10);
    expect(dues()[0]).toMatchObject({ document: id });
    expect(get("billing.document", id)).toMatchObject({
      state: "partial",
      open_amount: 2_400_000,
      payable: 2_800_000,
    });
    expect(get("billing.document", document)["state"]).toBe("cancelled");
    expect(refused("dukkan.invoice", { document })?.code).toBe("WRONG_STATUS");
    // The new one is cancelled as the first was.
    cancel(id);
    expect(onHand()).toBe(-10_000);
    expect(state(ada)).toMatchObject({ balance: 2_400_000 });
  });

  test("it is taken back while it has no invoice; what was paid stays the customer's", () => {
    const { ada, call, cancel, document, dues, onHand, state } = cancelled();
    call("schedules.rule.save", {
      version: null,
      earlyPct: 1_000,
      earlyMinDays: 1,
      latePct: 0,
      graceDays: 0,
    });
    call("billing.collect", {
      account: ada.id,
      amount: 216_000,
      document,
      discount: true,
    });
    cancel();
    call("dukkan.cancel", { document });
    // 4.000 down and 2.160 for an instalment of 2.400: the discount on it is no discount now.
    expect(state(ada)).toMatchObject({ balance: -616_000 });
    expect(dues()).toEqual([]);
    expect(onHand()).toBe(0);
  });

  test("the books owe its VAT by the invoice that stands", () => {
    const { call, cancel, document, journal, later, plan } = cancelled({
      downPayment: 0,
    });
    const held = (amount: number) => ({
      "party_kind:customer": amount,
      "other:manual": -amount,
    });
    later(20);
    cancel();
    expect(journal("2026-12-01", "2026-12-31")).toEqual([SALE]);
    expect(journal("2027-01-01", "2027-01-31")).toEqual([
      {
        "party_kind:customer": -2_800_000,
        "document_type:sales_invoice": 2_333_333,
        "vat_rate:2000": 466_667,
      },
      held(2_800_000),
    ]);
    later(31);
    const { id } = call<{ id: string }>("dukkan.invoice", { document });
    expect(journal("2027-02-01", "2027-02-28")).toEqual([
      SALE,
      held(-2_800_000),
    ]);
    // The months before it say what they said.
    expect(journal("2026-12-01", "2026-12-31")).toEqual([SALE]);
    call("dukkan.change", { plan, difference: -100_000 });
    cancel(id);
    later(31);
    call("dukkan.cancel", { document: id });
    expect(journal("2027-03-01", "2027-03-31")).toEqual([
      held(-2_800_000),
      { "party_kind:customer": 100_000, "other:discount_given": -100_000 },
    ]);
    // Over all of it nothing is left.
    const left = new Map<string, number>();
    for (const legs of journal("2026-12-01", "2027-03-31"))
      for (const [key, amount] of Object.entries(legs))
        left.set(key, (left.get(key) ?? 0) + amount);
    expect([...left.values()].every((amount) => amount === 0)).toBe(true);
  });
});

describe("the sector's hooks", () => {
  test("an engine's operation refused inside the sector's takes all of it back", () => {
    const { ada, dues, list, refused, state } = openShop();
    expect(
      refused("dukkan.sell", {
        account: ada.id,
        total: 2_800_000,
        downPayment: 400_000,
        isStopped: true,
      })
    ).toMatchObject({ code: "NOT_FOUND", message: "Belge bulunamadı." });
    expect(dues()).toEqual([]);
    expect(list("billing.document")).toEqual([]);
    expect(state(ada)).toMatchObject({ balance: 0 });
  });

  test("an operation nobody registered is a fault, and nothing is written", () => {
    const { ada, answer, list } = openShop();
    expect(() =>
      answer("dukkan.sell", { account: ada.id, total: 100, isLost: true })
    ).toThrow();
    expect(list("billing.document")).toEqual([]);
  });

  test("a merge takes along what the sector keeps of the person", () => {
    const { account, ada, call, moves } = openShop();
    const twin = account("Ada Yılmaz");
    call("party.duplicates.merge", { keep: ada.id, merge: twin.id });
    expect(moves).toHaveLength(1);
  });

  test("Geri al never offers a part of what the sector wrote whole", () => {
    const { call, sell } = openShop();
    const before = call("core.undo.peek");
    sell();
    expect(call("core.undo.peek")).toEqual(before);
  });

  test("what waits, its channels, outputs and defaults are the program's", () => {
    const { call } = openShop();
    expect(call("dashboard.today")).toMatchObject({
      waiting: [{ title: "Bekleyen", open: { screen: "sale" } }],
    });
    expect(SHOP.channels).not.toEqual(defineBookkeepingProgram(SPEC).channels);
    expect(SHOP.outputNames["contract"]).toBe("Sözleşme");
    expect(SHOP.settingDefaults["dukkan.count"]).toBe(10);
  });

  test("a menu item nobody registered stops the start", () => {
    expect(() =>
      defineBookkeepingProgram({ ...SPEC, menu: ["today", "sale", "reports"] })
    ).toThrow(TypeError);
  });

  test("a report whose group no page would show stops the start", () => {
    const report = {
      id: "dukkan.sales",
      group: "satis",
      title: "Satışlar",
      source: () => ({ sql: "SELECT 1 AS id", params: [] }),
      rowKey: "id",
      columns: [{ key: "id", label: "No", kind: "text" }],
    } as const;
    const withGroup = (group: string) =>
      defineBookkeepingProgram({
        ...SPEC,
        sector: defineSector<never, BookkeepingPoints>({
          id: "dukkan",
          label: "Dükkân",
          points: { reports: [{ ...report, group }] },
        }),
      });
    expect(() => withGroup("satis")).toThrow(TypeError);
    expect(withGroup("dukkan").sector?.id).toBe("dukkan");
    expect(withGroup("party").sector?.id).toBe("dukkan");
  });

  test("a program without a sector is the engine as it is", () => {
    const program = defineBookkeepingProgram(SPEC);
    expect(program.sector).toBeNull();
    expect(program.menu).toEqual(MENU_ITEMS);
    expect(program.reportGroups.map(({ id }) => id)).toEqual([
      "dashboard",
      "party",
      "billing",
      "schedules",
      "cheques",
      "treasury",
      "catalog",
    ]);
    const { call } = openBooks({ program });
    expect(call<{ waiting: unknown[] }>("dashboard.today").waiting).toEqual([]);
  });
});

const SPEC = { id: "deneme", name: "Deneme", glyph: "program-frame" };
