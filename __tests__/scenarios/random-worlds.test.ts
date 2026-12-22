import { checkWorlds, runWorld } from "@handijitcom/engine-kit/testing";
import type { Invariant, WorldStep } from "@handijitcom/engine-kit/testing";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { createTestWorld } from "@handijitcom/engine-bookkeeping-and-finance/testing";
import type { TestWorld } from "@handijitcom/engine-bookkeeping-and-finance/testing";
import { describe, expect, it } from "vitest";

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
};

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
  const second = save("catalog.warehouse", {
    code: "D2",
    name: "Depo 2",
    kind: "warehouse",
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
    money: [
      { name: "Merkez kasa", kind: "cash", opening_balance: 200_000 },
      { name: "Şube kasası", kind: "cash" },
      { name: "Banka", kind: "bank", opening_balance: 500_000 },
    ].map((account) => save("treasury.account", account)),
    spending: save("treasury.category", { name: "Yakıt" }),
    locked: null,
  };
};

const pick = <T>(rows: readonly T[], draw: number): T =>
  rows[Math.floor(draw * rows.length)] as T;

/** What succeeded at least once: a world that only refuses proves nothing. */
const done = new Set<string>();

/** Asks for an operation; a refusal is an answer, a fault breaks the world. */
const ask = ({ host }: World, channel: string, input: unknown): unknown => {
  const answer = host.answer<{ ok: boolean; code?: string }>(channel, input);
  if (answer.ok) done.add(channel);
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
  letter: (world, [who = 0, back = 0]) =>
    ask(world, "party.letter:save", {
      account: pick(world.accounts, who),
      as_of: dayOf(world, Math.floor(back * 5)),
    }),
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
    if (answer === "ok")
      world.accounts.splice(world.accounts.indexOf(merged), 1);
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
  cancelBill: (world, [which = 0, back = 0]) => {
    const bills = all<{ id: string }>(
      world,
      "SELECT id FROM commercialdocument_document WHERE finalized_at IS NOT NULL ORDER BY id"
    );
    if (bills.length === 0) return "none";
    const { id } = pick(bills, which);
    if (back < 0.7)
      return ask(world, "billing.document.cancel", { id, reason: "Yanlış" });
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
        return balance === moved?.total && (index === 2 || balance >= 0)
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
    exec: (world, step) =>
      (STEPS[step.op] as (typeof STEPS)[string])(world, step.draws),
    invariants: INVARIANTS,
    teardown: ({ host }) => {
      host.close();
    },
    ...(log === undefined ? {} : { log }),
  });

// S17 over what this version has: the cariler, their promises, the stock and the locked days.
describe("S17: random worlds keep section 3.5's promises", () => {
  it("keeps every invariant over 200 seeds", () => {
    expect(
      checkWorlds({
        seeds: Array.from({ length: 200 }, (_, index) => index + 1),
        length: 40,
        ops: ["entry", "entry", "entry", ...Object.keys(STEPS)],
        run,
      })
    ).toEqual([]);
    expect([...done].sort()).toEqual([
      "billing.collect",
      "billing.document.cancel",
      "billing.invoice.issue",
      "billing.invoice.return",
      "billing.pay",
      "catalog.count.apply",
      "catalog.stock.enter",
      "catalog.stock.out",
      "catalog.stock.reverse",
      "catalog.stock.transfer",
      "party.account:save",
      "party.duplicates.merge",
      "party.letter:save",
      "party.movement:remove",
      "party.promise.scan",
      "party.promise:save",
      "party.quickMovement",
      "settings.period.lock",
      "treasury.movement.takeBack",
      "treasury.quickExpense",
      "treasury.session.close",
      "treasury.transfer",
    ]);
  }, 600_000);
});
