import type { MovementId } from "@handijitcom/domain-party";
import { checkWorlds, runWorld } from "@handijitcom/engine-kit/testing";
import type { Invariant, WorldStep } from "@handijitcom/engine-kit/testing";
import { checkStatements } from "@handijitcom/matching/testing";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import {
  createTestWorld,
  pastReports,
} from "@handijitcom/engine-bookkeeping-and-finance/testing";
import type { TestWorld } from "@handijitcom/engine-bookkeeping-and-finance/testing";
import { describe, expect, it } from "vitest";

import { agingGaps, duePageGaps, letterGaps } from "../support/equalities";

type World = {
  readonly host: TestWorld;
  readonly engine: BookkeepingWorld;
  readonly clock: { now: number };
  readonly accounts: string[];
  readonly products: readonly string[];
  readonly warehouses: readonly string[];
  /** A till, a second till and a bank, in lira. */
  readonly money: readonly string[];
  readonly spending: string;
  /** What the locked days held when they were locked (invariant 7). */
  locked: { readonly to: string; readonly lines: string } | null;
  /** The month handed to the accountant, with the file as it was that day. */
  handed: { readonly id: string; readonly file: string } | null;
  /** The steps taken so far. */
  steps: number;
  /** How far below nothing taking a mistake back left each till: no other way may leave it there. */
  readonly floors: Map<string, number>;
};

/** Three reports of every cari are read at every so many steps: at each they take minutes. */
const AGING_EVERY = 5;

const START = Date.parse("2026-11-02T09:00:00Z");
const DAY_MS = 86_400_000;

const setup = (): World => {
  const clock = { now: START };
  let engine: BookkeepingWorld | undefined;
  const host = createTestWorld({
    now: () => clock.now,
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
  });
  const save = (channel: string, values: object): string =>
    host.call<{ id: string }>(`${channel}:save`, values).id;
  host.call("accountingExport.codes.save", {
    items: host
      .call<{ type: string; code: string; side: string }[]>(
        "accountingExport.codes",
        {}
      )
      .map(({ code, side, type }) => ({ type, code, side, value: type })),
  });
  const second = save("catalog.warehouse", {
    code: "D2",
    name: "Depo 2",
    kind: "warehouse",
  });
  const money = [
    { name: "Merkez kasa", kind: "cash", opening_balance: 200_000 },
    { name: "Şube kasası", kind: "cash" },
    { name: "Banka", kind: "bank", opening_balance: 500_000 },
  ].map((account) => save("treasury.account", account));
  const spending = save("treasury.category", { name: "Yakıt" });
  save("schedules.recurring", {
    name: "Kira",
    kind: "payment",
    category: spending,
    amount: 30_000,
    frequency: "weekly",
    start: "2026-10-20",
  });
  return {
    host,
    engine: engine as BookkeepingWorld,
    clock,
    accounts: ["Ayşe", "Veli", "Can", "Demir"].map((name, index) =>
      save("party.account", {
        name,
        kind: "both",
        ...(index === 0 ? {} : { opening_balance: index * 10_000 }),
        ...(index === 3 ? { credit_limit: 60_000 } : {}),
      })
    ),
    products: ["Vida", "Boya"].map((name) =>
      save("catalog.product", { name, opening_stock: 100_000 })
    ),
    warehouses: [(engine as BookkeepingWorld).warehouse(), second],
    money,
    spending,
    locked: null,
    handed: null,
    steps: 0,
    floors: new Map(),
  };
};

const pick = <T>(rows: readonly T[], draw: number): T =>
  rows[Math.floor(draw * rows.length)] as T;

/** What succeeded at least once: a world that only refuses proves nothing. */
const done = new Set<string>();

/** What takes something back, or moves it on, today: the days gone by keep their reports. */
const TODAYS: ReadonlySet<string> = new Set([
  "billing.document.cancel",
  "cheques.move",
  "cheques.takeBack",
  "party.movement:remove",
  "reconciliation.file.undo",
  "reconciliation.unmatch",
  "treasury.movement.takeBack",
]);

/** Asks for an operation; a refusal is an answer, a fault breaks the world. */
const ask = (world: World, channel: string, input: unknown): unknown => {
  const { host } = world;
  const past = (): string =>
    TODAYS.has(channel)
      ? JSON.stringify(pastReports(host, dayOf(world, 1)))
      : "";
  const before = past();
  const answer = host.answer<{ ok: boolean; code?: string }>(channel, input);
  if (answer.ok) {
    done.add(channel);
    // A mistake moved no money, so taking it back asks nothing, whatever the till holds since.
    if (TODAYS.has(channel)) {
      const { account, id: movement } = input as {
        account?: string;
        id?: string;
      };
      // Given back from a till it never came into, it is asked about; a transfer names both of its own.
      const [own] = all<{ account_id: string; group_id: string | null }>(
        world,
        "SELECT account_id, group_id FROM treasury_movement WHERE id = ?",
        movement ?? ""
      );
      const other =
        own?.account_id === account || own?.group_id != null
          ? undefined
          : account;
      for (const id of world.money) {
        const { balance } = host.call<{ balance: number }>(
          "treasury.account:get",
          id
        );
        if (balance < 0 && id !== other)
          world.floors.set(id, Math.min(balance, world.floors.get(id) ?? 0));
      }
    }
  }
  if (past() !== before)
    throw new Error(`${channel} changed the reports of the days gone by`);
  return answer.ok ? "ok" : answer.code;
};
const all = <Row>({ engine }: World, sql: string, ...params: string[]): Row[] =>
  engine.data.db.prepare(sql).all(...params) as Row[];

const dayOf = ({ clock }: World, back = 0): string =>
  new Date(clock.now - back * DAY_MS).toISOString().slice(0, 10);

/** Every line written into the locked days, as text. */
const linesTo = (world: World, to: string): string =>
  JSON.stringify([
    all(
      world,
      "SELECT id, date, side, amount, account_id FROM party_movement WHERE date <= ? ORDER BY id",
      to
    ).length,
    all(
      world,
      "SELECT SUM(CASE side WHEN 'debit' THEN amount ELSE -amount END) AS total FROM party_movement WHERE date <= ?",
      to
    ),
    all(
      world,
      "SELECT COUNT(*) AS lines, SUM(amount) AS total FROM treasury_movement WHERE date <= ?",
      to
    ),
  ]);

const chequesOf = (world: World) =>
  all<{ id: string; kind: string }>(
    world,
    "SELECT id, kind FROM treasury_cheque WHERE deleted_at IS NULL ORDER BY id"
  );

const duesOf = ({ host }: World) =>
  host.call<{
    rows: {
      id: string;
      kind: string;
      direction: string;
      open_amount: number;
      account: string;
    }[];
  }>("schedules.due:list", { limit: 200 }).rows;

const waitingLine = (world: World, draw: number) => {
  const lines = all<{ id: string; version: number; amount: number }>(
    world,
    `SELECT id, version, amount FROM matching_statement_line
      WHERE deleted_at IS NULL AND ignored = 0 ORDER BY id`
  );
  return lines.length === 0 ? undefined : pick(lines, draw);
};

/** What is settled against the statement lines (invariant 9). */
const SETTLED = `SELECT statement_line_id AS line_id, amount FROM treasury_movement
  WHERE statement_line_id IS NOT NULL AND deleted_at IS NULL
    AND reversed_by IS NULL AND reversal_of IS NULL`;

/** The file of a handed month; a refusal when the month has changed since. */
const fileOf = (world: World, id: string): string =>
  JSON.stringify(
    world.host.answer("outputs.excel", {
      output: "accounting-export",
      record: id,
    })
  );

/** The accountant's codes know what the world has added since: every line has one. */
const giveCodes = (world: World): void => {
  world.host.call("accountingExport.codes.save", {
    items: world.host
      .call<
        { type: string; code: string; side: string; value: string | null }[]
      >("accountingExport.codes", {})
      .filter(({ value }) => value === null)
      .map(({ code, side, type }) => ({ type, code, side, value: type })),
  });
};

const STEPS: Readonly<
  Record<string, (world: World, draws: readonly number[]) => unknown>
> = {
  entry: (world, [who = 0, amount = 0, way = 0, back = 0, due = 0]) =>
    ask(world, "party.quickMovement", {
      account: pick(world.accounts, who),
      amount: 1 + Math.floor(amount * 50_000),
      side: way < 0.5 ? "debit" : "credit",
      date: dayOf(world, Math.floor(back * 5)),
      ...(due < 0.5 ? {} : { due_date: dayOf(world, -Math.floor(due * 30)) }),
      ...(back < 0.5 ? {} : { reason: "Tanıdık" }),
    }),
  reverse: (world, [which = 0]) => {
    const line = pick(
      all<{ id: string; version: number }>(
        world,
        `SELECT id, version FROM party_movement
          WHERE reversed_by IS NULL AND reversal_of IS NULL ORDER BY id`
      ),
      which
    );
    return ask(world, "party.movement:remove", {
      id: line.id,
      version: line.version,
    });
  },
  opening: (world, [who = 0, amount = 0]) => {
    const { id, version } = world.host.call<{ id: string; version: number }>(
      "party.account:get",
      pick(world.accounts, who)
    );
    return ask(world, "party.account:save", {
      id,
      version,
      opening_balance: Math.floor(amount * 30_000),
    });
  },
  promise: (world, [who = 0, amount = 0, ahead = 0]) =>
    ask(world, "party.promise:save", {
      account: pick(world.accounts, who),
      promised_on: dayOf(world, -Math.floor(ahead * 4)),
      amount: 1 + Math.floor(amount * 20_000),
    }),
  scan: (world) => ask(world, "party.promise.scan", {}),
  letter: (world, [who = 0, back = 0]) => {
    const answer = world.host.answer<{
      ok: boolean;
      code?: string;
      row: { id: string };
    }>("party.letter:save", {
      account: pick(world.accounts, who),
      as_of: dayOf(world, Math.floor(back * 5)),
    });
    if (!answer.ok) return answer.code;
    done.add("party.letter:save");
    // It says what the account's lines say today; later ones may be written before its day.
    const gaps = letterGaps(world.host, answer.row.id);
    if (gaps.length > 0) throw new Error(gaps.join(", "));
    return "ok";
  },
  enter: (world, [what = 0, where = 0, many = 0]) =>
    ask(world, "catalog.stock.enter", {
      product: pick(world.products, what),
      warehouse: pick(world.warehouses, where),
      quantity: 1 + Math.floor(many * 90_000),
      unit_cost: Math.floor(many * 1_000_000),
    }),
  out: (world, [what = 0, where = 0, many = 0]) =>
    ask(world, "catalog.stock.out", {
      product: pick(world.products, what),
      warehouse: pick(world.warehouses, where),
      quantity: 1 + Math.floor(many * 90_000),
    }),
  transfer: (world, [what = 0, way = 0, many = 0]) => {
    const [from, to] =
      way < 0.5 ? world.warehouses : [...world.warehouses].reverse();
    return ask(world, "catalog.stock.transfer", {
      product: pick(world.products, what),
      from,
      to,
      quantity: 1 + Math.floor(many * 90_000),
    });
  },
  takeBack: (world, [which = 0]) =>
    ask(world, "catalog.stock.reverse", {
      movement: pick(
        all<{ id: string }>(world, "SELECT id FROM stock_movement ORDER BY id"),
        which
      ).id,
    }),
  count: (world, [where = 0, first = 0, second = 0]) => {
    const warehouse = pick(world.warehouses, where);
    const { rows } = world.host.call<{
      rows: { product: string; on_hand: number }[];
    }>("catalog.count.sheet", { warehouse });
    return ask(world, "catalog.count.apply", {
      warehouse,
      rows: rows.map(({ on_hand, product }, index) => ({
        product,
        on_hand,
        counted: Math.floor((index === 0 ? first : second) * 100_000),
      })),
    });
  },
  merge: (world, [keep = 0, going = 0]) => {
    if (world.accounts.length < 3) return "few";
    const merged = pick(world.accounts, going);
    const answer = ask(world, "party.duplicates.merge", {
      keep: pick(world.accounts, keep),
      merge: merged,
    });
    if (answer === "ok") {
      world.accounts.splice(world.accounts.indexOf(merged), 1);
      // The month's lines carry another cari's name now: it is handed over again.
      world.handed = null;
    }
    return answer;
  },
  spend: (world, [from = 0, amount = 0, back = 0]) =>
    ask(world, "treasury.quickExpense", {
      account: pick(world.money, from),
      category: world.spending,
      amount: 1 + Math.floor(amount * 60_000),
      date: dayOf(world, Math.floor(back * 5)),
    }),
  move: (world, [from = 0, to = 0, amount = 0]) =>
    ask(world, "treasury.transfer", {
      from: pick(world.money, from),
      to: pick(world.money, to),
      amount: 1 + Math.floor(amount * 90_000),
    }),
  undoMoney: (world, [which = 0, account = 0]) => {
    const line = pick(
      all<{ id: string }>(
        world,
        "SELECT id FROM treasury_movement ORDER BY created_at, id"
      ),
      which
    );
    return ask(world, "treasury.movement.takeBack", {
      id: line.id,
      reason: "Yanlış",
      account: pick(world.money, account),
    });
  },
  invoice: (world, [who = 0, kind = 0, what = 0, many = 0, price = 0]) => {
    const type = pick(
      ["sales_invoice", "sales_invoice", "purchase_invoice", "sales_dispatch"],
      kind
    );
    const goods = pick(
      world.host.call<{ variant: string; itemType: string; name: string }[]>(
        "billing.goods.find",
        {}
      ),
      what
    );
    const draft = world.host.call<{ id: string; version: number }>(
      "billing.document.write",
      {
        type,
        date: dayOf(world),
        accountId: pick(world.accounts, who),
        ...(type === "purchase_invoice"
          ? { externalRef: `A-${String(Math.floor(price * 1e9))}` }
          : {}),
        lines: [
          {
            item: { type: goods.itemType, id: goods.variant },
            description: goods.name,
            quantity: 1 + Math.floor(many * 50_000),
            unitCode: "C62",
            unitPrice: Math.floor(price * 900_000),
            vatRate: 2_000,
          },
        ],
      }
    );
    return ask(world, "billing.invoice.issue", {
      ...draft,
      ...(price < 0.5 ? {} : { reason: "Tanıdık" }),
    });
  },
  settleBill: (world, [which = 0, amount = 0, from = 0]) => {
    const bills = all<{ id: string; account: string; direction: string }>(
      world,
      `SELECT id, account_id AS account, direction FROM commercialdocument_document
        WHERE movement_id IS NOT NULL ORDER BY id`
    );
    if (bills.length === 0) return "none";
    const bill = pick(bills, which);
    return ask(
      world,
      bill.direction === "sales" ? "billing.collect" : "billing.pay",
      {
        account: bill.account,
        document: bill.id,
        place: pick(world.money, from),
        amount: 1 + Math.floor(amount * 60_000),
      }
    );
  },
  cancelBill: (world, [which = 0, back = 0, money = 0]) => {
    const bills = all<{ id: string }>(
      world,
      "SELECT id FROM commercialdocument_document WHERE finalized_at IS NOT NULL ORDER BY id"
    );
    if (bills.length === 0) return "none";
    const { id } = pick(bills, which);
    if (back < 0.1) return ask(world, "billing.document.copy", { id });
    if (back < 0.7)
      return ask(world, "billing.document.cancel", {
        id,
        money: money < 0.5 ? "returned" : "kept",
      });
    const draft = world.host.answer<{ value?: { id: string } }>(
      "billing.invoice.return",
      { id }
    ).value?.id;
    if (draft === undefined) return "refused";
    const [row] = all<{ version: number }>(
      world,
      "SELECT version FROM commercialdocument_document WHERE id = ?",
      draft
    );
    done.add("billing.invoice.return");
    return ask(world, "billing.invoice.issue", {
      id: draft,
      version: row?.version,
      reason: "İade",
    });
  },
  dayEnd: (world, [gap = 0, hand = 0]) => {
    const { tills } = world.host.call<{
      tills: {
        summary: { session: { id: string }; expected: number } | null;
      }[];
    }>("treasury.session.read", {});
    const counts = tills.flatMap(({ summary }) =>
      summary === null
        ? []
        : [
            {
              session: summary.session.id,
              counted: Math.max(
                0,
                summary.expected + Math.floor((gap - 0.5) * 2_000)
              ),
              note: "Sayım farkı",
              handover: hand < 0.5 ? null : world.money[2],
            },
          ]
    );
    return counts.length === 0
      ? "none"
      : ask(world, "treasury.session.close", { counts });
  },
  lock: (world) => {
    if (world.locked !== null) return "locked";
    const to = dayOf(world, 3);
    const answer = ask(world, "settings.period.lock", { through: to });
    if (answer === "ok") world.locked = { to, lines: linesTo(world, to) };
    return answer;
  },
  undo: (world) => {
    const last = world.host.call<{ label: string } | null>("core.undo.peek");
    const answer = ask(world, "core.undo", {});
    // A month whose codes are taken away is another month: it is handed over again.
    if (last?.label === "Hesap kodları") world.handed = null;
    // What was undone may be the lock itself, or a new account.
    const [lock] = world.host.call<{ lockedThrough: string }[]>(
      "settings.period.list"
    );
    if (lock?.lockedThrough !== world.locked?.to) {
      world.locked =
        lock === undefined
          ? null
          : {
              to: lock.lockedThrough,
              lines: linesTo(world, lock.lockedThrough),
            };
      world.handed = null;
    }
    return answer;
  },
  handOver: (world) => {
    if (world.handed !== null) return "handed";
    giveCodes(world);
    const answer = world.host.answer<{ ok: boolean; value?: { id: string } }>(
      "accountingExport.build",
      {
        period: "2026-10",
        hash: world.host.call<{ hash: string }>("accountingExport.check", {
          period: "2026-10",
        }).hash,
      }
    );
    if (answer.value === undefined) return "refused";
    done.add("accountingExport.build");
    const { id } = answer.value;
    world.handed = { id, file: fileOf(world, id) };
    // A later lock the user had put stays; an earlier one moves to the month's end.
    if (world.locked === null || world.locked.to < "2026-10-31")
      world.locked = { to: "2026-10-31", lines: linesTo(world, "2026-10-31") };
    return "ok";
  },
  cheque: (world, [who = 0, way = 0, amount = 0, ahead = 0, back = 0]) =>
    ask(world, way < 0.7 ? "cheques.receive" : "cheques.issue", {
      account: pick(world.accounts, who),
      date: dayOf(world, Math.floor(back * 5)),
      items: [
        {
          kind: amount < 0.8 ? "cheque" : "promissory_note",
          number: String(Math.floor(amount * 1e9)),
          due_date: dayOf(world, -Math.floor(ahead * 30)),
          amount: 1 + Math.floor(amount * 60_000),
          bank: "Banka",
        },
      ],
    }),
  moveCheque: (world, [which = 0, way = 0, where = 0, who = 0, fee = 0]) => {
    const cheques = chequesOf(world);
    if (cheques.length === 0) return "none";
    const { id, kind } = pick(cheques, which);
    const { next } = world.host.call<{ next: string[] }>("cheques.view", {
      id,
    });
    if (next.length === 0) return "closed";
    const to = pick(next, way);
    const isParty = to === "endorsed";
    const isPlaced = [
      "sent_for_collection",
      "pledged",
      "collected",
      "paid",
    ].includes(to);
    return ask(world, "cheques.move", {
      ids: [id],
      to,
      place: isPlaced ? pick(world.money, where) : null,
      account: isParty ? pick(world.accounts, who) : null,
      ...(to === "bounced" && fee < 0.5 ? { fee: 250 } : {}),
      ...(to === "bounced" && kind === "cheque"
        ? { bank_note: "Karşılığı yoktur", bank_liability: 0 }
        : {}),
    });
  },
  takeBackCheque: (world, [which = 0]) => {
    const cheques = chequesOf(world);
    return cheques.length === 0
      ? "none"
      : ask(world, "cheques.takeBack", { id: pick(cheques, which).id });
  },
  recur: (world) => ask(world, "schedules.recurring.run", {}),
  postpone: (world, [which = 0, ahead = 0]) => {
    const dues = duesOf(world);
    if (dues.length === 0) return "none";
    const due = pick(dues, which);
    return ask(world, "schedules.postpone", {
      id: due.id,
      dueDate: dayOf(world, -Math.floor(ahead * 40)),
      reason: "Anlaştık",
    });
  },
  /** A day agreed for a debt to us in the ledger alone, without a postponement beside it. */
  agree: (world, [which = 0, ahead = 0]) => {
    const debts = duesOf(world).filter(
      ({ direction, kind }) =>
        direction === "receivable" &&
        ["invoice", "opening", "movement"].includes(kind)
    );
    if (debts.length === 0) return "none";
    world.engine.party.ledger.setDue({
      movementId: pick(debts, which).id as MovementId,
      dueOn: dayOf(world, -Math.floor(ahead * 40)),
    });
    done.add("party.ledger.setDue");
    return "ok";
  },
  payPlanned: (world, [which = 0, from = 0, way = 0]) => {
    const planned = duesOf(world).filter(({ kind }) => kind === "planned");
    if (planned.length === 0) return "none";
    const { id } = pick(planned, which);
    return way < 0.7
      ? ask(world, "schedules.planned.pay", {
          id,
          place: pick(world.money, from),
        })
      : ask(world, "schedules.planned.skip", { id });
  },
  lateCharge: (world, [pct = 0, who = 0]) => {
    const { version } = world.host.call<{ version: number | null }>(
      "schedules.rule.get",
      {}
    );
    ask(world, "schedules.rule.save", {
      version,
      earlyPct: 0,
      earlyMinDays: 0,
      latePct: Math.floor(pct * 500),
      graceDays: 0,
    });
    return ask(world, "schedules.lateCharge.draft", {
      account: pick(world.accounts, who),
    });
  },
  statement: (world, [first = 0, second = 0, back = 0]) => {
    // One line is money the program may know, the other is the bank's own.
    const known = all<{ amount: number; date: string }>(
      world,
      "SELECT amount, date FROM treasury_movement WHERE account_id = ? ORDER BY id",
      world.money[2] as string
    );
    const like = pick(known, first);
    return ask(world, "reconciliation.file.import", {
      account: world.money[2],
      fileName: "ekstre.xlsx",
      rows: [
        [like.date, "HAVALE", like.amount],
        [
          dayOf(world, Math.floor(back * 5)),
          `EFT ${String(Math.floor(second * 1e6))}`,
          Math.floor((second - 0.5) * 40_000) + 0.5,
        ],
      ],
      mapping: { date: 0, description: 1, amount: 2 },
    });
  },
  matchLine: (world, [which = 0, way = 0, who = 0, where = 0]) => {
    const line = waitingLine(world, which);
    if (line === undefined) return "none";
    const money = all<{ id: string }>(
      world,
      "SELECT id FROM treasury_movement WHERE account_id = ? AND amount = ? ORDER BY id",
      world.money[2] as string,
      String(line.amount)
    );
    const target =
      way < 0.4 && money.length > 0
        ? { kind: "movement", movement: pick(money, who).id }
        : way < 0.6
          ? { kind: "account", account: pick(world.accounts, who) }
          : way < 0.8
            ? { kind: "transfer", place: pick(world.money, where) }
            : { kind: "category", category: world.spending };
    return ask(world, "reconciliation.match", {
      items: [{ line: line.id, target }],
    });
  },
  confirmSure: (world) => {
    const sure = world.host
      .call<{ line: string; isSure: boolean; target: object }[]>(
        "reconciliation.suggest",
        { account: world.money[2] }
      )
      .filter(({ isSure }) => isSure);
    return sure.length === 0
      ? "none"
      : ask(world, "reconciliation.match", {
          items: sure.map(({ line, target }) => ({ line, target })),
        });
  },
  unmatch: (world, [which = 0, way = 0]) => {
    const lines = all<{ id: string }>(
      world,
      "SELECT id FROM matching_statement_line WHERE deleted_at IS NULL ORDER BY id"
    );
    return lines.length === 0
      ? "none"
      : ask(world, "reconciliation.unmatch", {
          line: pick(lines, which).id,
          takeBack: way < 0.5,
        });
  },
  ignoreLine: (world, [which = 0]) => {
    const line = waitingLine(world, which);
    return line === undefined
      ? "none"
      : ask(world, "reconciliation.ignore", {
          line: line.id,
          version: line.version,
          reason: "Bizim değil",
        });
  },
  undoFile: (world, [which = 0]) => {
    const files = all<{ id: string }>(
      world,
      "SELECT id FROM matching_statement_import WHERE deleted_at IS NULL ORDER BY id"
    );
    return files.length === 0
      ? "none"
      : ask(world, "reconciliation.file.undo", {
          batchId: pick(files, which).id,
        });
  },
  day: (world) => {
    world.clock.now += DAY_MS;
  },
};

const INVARIANTS: readonly Invariant<World>[] = [
  {
    // 1 and 8: the ledger, the statement, the open items and the shown balance are one.
    name: "the accounts add up",
    check: (world) =>
      world.accounts.flatMap((account) => {
        const { balance } = world.host.call<{ balance: number }>(
          "party.account.state",
          { account }
        );
        const { closing } = world.host.call<{ closing: number }>(
          "party.account.statement",
          { account }
        );
        const [ledger] = all<{ total: number }>(
          world,
          `SELECT COALESCE(SUM(CASE side WHEN 'debit' THEN amount ELSE -amount END), 0) AS total
            FROM party_movement WHERE account_id = ?`,
          account
        );
        const [open] = all<{ debit: number; credit: number }>(
          world,
          `SELECT COALESCE(SUM(CASE m.side WHEN 'debit' THEN o.open_amount END), 0) AS debit,
             COALESCE(SUM(CASE m.side WHEN 'credit' THEN o.open_amount END), 0) AS credit
            FROM party_open_item o JOIN party_movement m ON m.id = o.movement_id
            WHERE o.account_id = ?`,
          account
        );
        const sums = [
          closing,
          ledger?.total,
          (open?.debit ?? 0) - (open?.credit ?? 0),
        ];
        return sums.every((sum) => sum === balance)
          ? []
          : [`${account}: ${String(balance)} against ${sums.join(", ")}`];
      }),
  },
  {
    // 1: what is on hand is what moved.
    name: "the stock adds up",
    check: (world) =>
      all<{ variant: string; gap: number }>(
        world,
        `SELECT s.variant_id AS variant, s.quantity - COALESCE((SELECT SUM(m.direction * m.quantity)
             FROM stock_movement m WHERE m.variant_id = s.variant_id
              AND m.warehouse_id = s.warehouse_id), 0) AS gap FROM stock_summary s`
      )
        .filter(({ gap }) => gap !== 0)
        .map(({ gap, variant }) => `${variant}: ${String(gap)}`),
  },
  {
    // 1: what a till holds is what moved, never below nothing, and a transfer neither makes nor
    // loses money.
    name: "the tills and the bank add up",
    check: (world) => [
      ...world.money.flatMap((id, index) => {
        const { balance } = world.host.call<{ balance: number }>(
          "treasury.account:get",
          id
        );
        const [moved] = all<{ total: number }>(
          world,
          "SELECT COALESCE(SUM(amount), 0) AS total FROM treasury_movement WHERE account_id = ?",
          id
        );
        // No world says yes to a question, so no way of writing may leave a till below nothing.
        return balance === moved?.total &&
          (index === 2 || balance >= (world.floors.get(id) ?? 0))
          ? []
          : [`${id}: ${String(balance)} against ${String(moved?.total)}`];
      }),
      ...all<{ id: string; total: number }>(
        world,
        `SELECT group_id AS id, SUM(amount) AS total FROM treasury_movement
          WHERE kind LIKE 'transfer%' GROUP BY group_id HAVING SUM(amount) <> 0`
      ).map(({ id, total }) => `${id}: ${String(total)}`),
    ],
  },
  {
    // 2 and 3: what a document posted is what it says, and a cancelled one owes nothing.
    name: "a document and its debt are one",
    check: (world) =>
      all<{ id: string }>(
        world,
        `SELECT d.id FROM commercialdocument_document d
            LEFT JOIN party_movement m ON m.id = d.movement_id
            LEFT JOIN party_open_item o ON o.movement_id = m.id
          WHERE d.finalized_at IS NOT NULL AND m.id IS NOT NULL AND (m.amount <> d.payable_amount
            OR COALESCE(o.open_amount, 0) > m.amount
            OR (EXISTS (SELECT 1 FROM commercialdocument_event e WHERE e.document_id = d.id
                AND e.kind = 'cancelled') AND (o.open_amount > 0 OR m.reversed_by IS NULL)))`
      ).map(({ id }) => id),
  },
  {
    // 7: nothing is written into a locked day, nor taken out of it.
    name: "a locked period does not change",
    check: (world) =>
      world.locked === null ||
      linesTo(world, world.locked.to) === world.locked.lines
        ? []
        : [world.locked.to],
  },
  {
    name: "a handed month stays as it was handed",
    check: (world) =>
      world.handed === null ||
      fileOf(world, world.handed.id) === world.handed.file
        ? []
        : [world.handed.id],
  },
  {
    // 4: a due is what is still open of its debt; a closed one is in no list.
    name: "nothing closed falls due",
    check: (world) =>
      duesOf(world).flatMap(({ id, kind, open_amount: open }) => {
        if (
          kind === "planned" ||
          kind === "cheque" ||
          kind === "promissory_note"
        )
          return open > 0 ? [] : [id];
        const [item] = all<{ open: number }>(
          world,
          "SELECT open_amount AS open FROM party_open_item WHERE movement_id = ?",
          id
        );
        return open > 0 && item?.open === open ? [] : [id];
      }),
  },
  {
    // A cheque's money is where its state says: in once collected, out once paid, else nowhere.
    // Money of a counted day is taken back by a movement that names it, not by a reversal.
    name: "a cheque and its money are one",
    check: (world) =>
      all<{ id: string }>(
        world,
        `SELECT q.id FROM treasury_cheque q WHERE q.deleted_at IS NULL
          AND COALESCE((SELECT SUM(m.amount) FROM treasury_movement m WHERE EXISTS (
              SELECT 1 FROM treasury_cheque_event e WHERE e.cheque_id = q.id
                AND e.movement_id IN (m.id, m.reversal_of, m.document_ref_id))), 0)
            <> CASE WHEN q.status = 'collected' THEN q.amount
              WHEN q.direction = 'issued' AND q.status = 'paid' THEN -q.amount ELSE 0 END`
      ).map(({ id }) => id),
  },
  {
    // 9: a statement line is met once, whole, by live money.
    name: "a statement line is met once",
    check: ({ engine }) =>
      checkStatements(engine.data.db, SETTLED).map(
        ({ ids, rule }) => `${rule}: ${ids.join(", ")}`
      ),
  },
  {
    // The same debt is late, or falls due, on every screen that says so: Vadeler and the two aging
    // reports, account by account.
    name: "Vadeler and the aging reports are one",
    check: ({ host, steps }) =>
      steps % AGING_EVERY === 0 ? agingGaps(host) : [],
  },
  {
    name: "a page of Vadeler is the page of every line in order",
    check: (world) =>
      world.steps % AGING_EVERY === 0
        ? duePageGaps(world.host, world.engine, dayOf(world))
        : [],
  },
  {
    name: "an account has one open promise task at most",
    check: (world) =>
      all<{ id: string }>(
        world,
        `SELECT target_id AS id FROM reminder_task WHERE kind = 'party.promise'
          AND status = 'open' AND deleted_at IS NULL GROUP BY target_id HAVING COUNT(*) > 1`
      ).map(({ id }) => id),
  },
];

const run = (steps: readonly WorldStep[], log?: (line: string) => void) =>
  runWorld<World>({
    steps,
    setup,
    exec: (world, step) => {
      world.steps += 1;
      return (STEPS[step.op] as (typeof STEPS)[string])(world, step.draws);
    },
    invariants: INVARIANTS,
    teardown: ({ host }) => {
      host.close();
    },
    ...(log === undefined ? {} : { log }),
  });

/** Two hundred worlds, in four parts so that none of them holds the run for long. */
const SEEDS = Array.from(
  { length: Number(process.env.SEEDS ?? 200) },
  (_, index) => index + 1
);
const PARTS = [0, 1, 2, 3];

// S17: every module's writes, in any order.
describe("S17: random worlds keep section 3.5's promises", () => {
  it.each(PARTS)(
    "keeps every invariant, part %i",
    (part) => {
      expect(
        checkWorlds({
          seeds: SEEDS.filter((seed) => seed % PARTS.length === part),
          length: 60,
          ops: ["entry", "entry", "entry", ...Object.keys(STEPS)],
          run,
        })
      ).toEqual([]);
    },
    300_000
  );

  // A shorter run asked for by hand meets fewer of the writes.
  it.skipIf(process.env.SEEDS !== undefined)(
    "does every write in some world",
    () => {
      expect([...done].sort()).toEqual([
        "accountingExport.build",
        "billing.collect",
        "billing.document.cancel",
        "billing.document.copy",
        "billing.invoice.issue",
        "billing.invoice.return",
        "billing.pay",
        "catalog.count.apply",
        "catalog.stock.enter",
        "catalog.stock.out",
        "catalog.stock.reverse",
        "catalog.stock.transfer",
        "cheques.issue",
        "cheques.move",
        "cheques.receive",
        "cheques.takeBack",
        "core.undo",
        "party.account:save",
        "party.duplicates.merge",
        "party.ledger.setDue",
        "party.letter:save",
        "party.movement:remove",
        "party.promise.scan",
        "party.promise:save",
        "party.quickMovement",
        "reconciliation.file.import",
        "reconciliation.file.undo",
        "reconciliation.ignore",
        "reconciliation.match",
        "reconciliation.unmatch",
        "schedules.lateCharge.draft",
        "schedules.planned.pay",
        "schedules.planned.skip",
        "schedules.postpone",
        "schedules.recurring.run",
        "schedules.rule.save",
        "settings.period.lock",
        "treasury.movement.takeBack",
        "treasury.quickExpense",
        "treasury.session.close",
        "treasury.transfer",
      ]);
    }
  );
});
