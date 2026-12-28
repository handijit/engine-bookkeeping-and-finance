import { addDays } from "@handijitcom/date";
import type { Kurus, Pct2, Price4, Qty4 } from "@handijitcom/decimal";
import { BILLING_SCHEDULE_RECORD_TYPES } from "@handijitcom/domain-billing-schedule";
import type {
  LateRule,
  RecurringRunId,
  RecurringTask,
  RecurringTaskId,
  RecurringTaskInput,
} from "@handijitcom/domain-billing-schedule";
import { documentSearchFilter } from "@handijitcom/domain-commercial-document/sqlite";
import type { AccountId, MovementId } from "@handijitcom/domain-party";
import { computeDueDate } from "@handijitcom/domain-party";
import {
  CHEQUE_TARGET,
  DUE,
  DUE_LINE_SQL,
  DUE_OWN_DAY_SQL,
  DUE_REST_SQL,
  DUE_SQL,
  PLAN_LINES,
  RECURRING,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type {
  DueDirection,
  DueState,
  RecurringKind,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { refusalOf } from "@handijitcom/engine-kit";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  fieldOf,
  inClause,
  operation,
  operationTable,
  rangeClause,
  searchClause,
  withColumns,
} from "@handijitcom/engine-kit/sqlite";
import type { Clause, OperationTable } from "@handijitcom/engine-kit/sqlite";
import { searchWords, uniqueKey } from "@handijitcom/data";
import { z } from "zod";

import { conditionOf, IN, readFound, refuse } from "../kit";
import type { Reader } from "../kit";
import type { BookkeepingWorld } from "../world";
import { DOCUMENT_SOURCE } from "./billing";
import type { TreasuryFaces } from "./treasury";
import {
  dueColumns,
  phoneColumns,
  recurringAccounts,
  recurringPlaces,
} from "../list-columns";

const RUN = BILLING_SCHEDULE_RECORD_TYPES.recurringRun;
const GENERAL_RULE = "Genel kural";
/** One of a thing on an invoice line (`Qty4`), and a kuruş as a unit price (`Price4`). */
const ONE = 10_000 as Qty4;
const priceOf = (amount: number): Price4 => (amount * 100) as Price4;

/** One line of Vadeler, as `DUE_SQL` reads it. */
type DueRow = {
  readonly id: string;
  readonly source_type: string;
  readonly source_id: string;
  readonly direction: DueDirection;
  readonly kind: string;
  readonly account: string | null;
  /** The invoice the debt is of, when it is one's. */
  readonly document: string | null;
  readonly name: string;
  readonly reference: string;
  readonly description: string;
  readonly date: string;
  readonly original_date: string;
  readonly due_date: string;
  readonly open_amount: number;
  readonly currency: string;
};

/** The late debts of a cari, the oldest first: what its lateness letter lists. */
const lateDuesOf = (
  read: Reader,
  account: string,
  today: string
): readonly DueRow[] =>
  read.all<DueRow>(
    `SELECT * FROM (${DUE_SQL}) WHERE account = ? AND direction = 'receivable'
        AND source_type <> '${CHEQUE_TARGET}' AND due_date < ?
      ORDER BY due_date, id`,
    account,
    today
  );

/** What falls due on a side: late, today, and in the seven days after it; in lira. */
type DueTotals = {
  readonly overdue: number;
  readonly today: number;
  readonly week: number;
};

const dueTotals = (
  read: Reader,
  today: string
): Readonly<Record<DueDirection, DueTotals>> => {
  const week = addDays(today, 7);
  const rows = read.all<DueTotals & { direction: DueDirection }>(
    `SELECT direction, SUM(CASE WHEN due_date < ? THEN open_base ELSE 0 END) AS overdue,
        SUM(CASE WHEN due_date = ? THEN open_base ELSE 0 END) AS today,
        SUM(CASE WHEN due_date > ? THEN open_base ELSE 0 END) AS week
      FROM (${DUE_LINE_SQL}) WHERE due_date <= ? GROUP BY direction`,
    today,
    today,
    today,
    week
  );
  const of = (wanted: DueDirection): DueTotals => {
    const row = rows.find(({ direction }) => direction === wanted);
    return {
      overdue: row?.overdue ?? 0,
      today: row?.today ?? 0,
      week: row?.week ?? 0,
    };
  };
  return { receivable: of("receivable"), payable: of("payable") };
};

/** What Vadeler is ordered by, over `DUE_LINE_SQL`. */
const LINE_SORTS: Readonly<Record<string, string>> = {
  name: `COALESCE((SELECT c.name_sort FROM party_account a
    JOIN party_contact c ON c.id = a.contact_id WHERE a.id = account), own_name)`,
};

/**
 * The first `count` lines of Vadeler by their day: as many of the debts on their own day, which are
 * read in that order, beside all of the few others.
 */
const firstByDay = (where: Clause, orderBy: string, count: number) => {
  const chosen = conditionOf(where);
  return {
    from: `(SELECT * FROM (SELECT id, due_date FROM (${DUE_OWN_DAY_SQL})
        WHERE ${chosen} ORDER BY ${orderBy} LIMIT ?)
      UNION ALL SELECT id, due_date FROM (${DUE_REST_SQL}) WHERE ${chosen})`,
    // The marks stand inside `from`, before any of the page's own.
    where: { sql: "1", params: [...where.params, count, ...where.params] },
  };
};

/** How often a record repeats, as the calendar rule says it and back. */
const RULES = {
  weekly: { frequency: "weekly", interval: 1 },
  monthly: { frequency: "monthly", interval: 1 },
  quarterly: { frequency: "monthly", interval: 3 },
  yearly: { frequency: "yearly", interval: 1 },
} as const;
type Often = keyof typeof RULES;
type Rule = RecurringTaskInput["rule"];

const oftenOf = ({ frequency, interval }: Rule): Often =>
  frequency === "monthly" && interval === 3
    ? "quarterly"
    : (frequency as Often);

/** What a recurring record needs besides its amount and cari. */
type Template = {
  readonly category: string | null;
  readonly place: string | null;
  readonly vatRate: number | null;
};
const templateOf = ({ template }: RecurringTask): Template =>
  template as unknown as Template;

/** `schedules`: what falls due, the records that repeat, late charges and early discounts. */
const schedulesModule = (
  world: BookkeepingWorld,
  { entryWithin }: TreasuryFaces
): OperationTable => {
  const {
    billingSchedule,
    clock,
    data,
    documents,
    operations,
    party,
    read,
    record,
    registry,
    vatRate,
  } = world;

  // --- Vadeler ----------------------------------------------------------------------------
  const dueSelect = (today: string): string => `*, NULL AS deleted_at,
    MAX(CAST(julianday('${today}') - julianday(due_date) AS INTEGER), 0) AS days_late,
    CASE WHEN due_date < '${today}' THEN 'overdue' WHEN due_date = '${today}' THEN 'today'
      ELSE 'waiting' END AS state`;
  const stateClause = (states: readonly DueState[], today: string) =>
    allOf([
      {
        sql: states
          .map(
            (state) =>
              `due_date ${{ overdue: "<", today: "=", waiting: ">" }[state]} '${today}'`
          )
          .join(" OR "),
        params: [],
      },
    ]);
  /**
   * A word of the search in a line's own text, in its cari's or, when it has a digit in it, in its
   * document's: a name is the cari's own.
   */
  const matchesWord = (word: string) => {
    const like = `% ${word}%`;
    const inOwn = `(' ' || own) LIKE ?
      OR account IN (SELECT a.id FROM party_account a JOIN party_contact c ON c.id = a.contact_id
        WHERE (' ' || c.search) LIKE ?)`;
    const found = /\d/u.test(word) ? documentSearchFilter(read, word) : null;
    if (found === null) return { sql: inOwn, params: [like, like] };
    const documents = found.isNarrow
      ? `SELECT doc.movement_id FROM commercialdocument_document doc
          WHERE doc.deleted_at IS NULL AND doc.movement_id IS NOT NULL AND ${found.sql}`
      : `SELECT o.movement_id FROM party_open_item o
          CROSS JOIN commercialdocument_document doc
            INDEXED BY bookkeeping_document_movement_idx ON doc.movement_id = o.movement_id
          WHERE doc.deleted_at IS NULL AND ${found.sql}`;
    return {
      sql: `${inOwn} OR id IN (${documents})
        OR id IN (SELECT pa.party_movement_id FROM ${PLAN_LINES} AND pa.source_id IN (
          SELECT doc.id FROM commercialdocument_document doc
            WHERE doc.deleted_at IS NULL AND ${found.sql}))`,
      params: [like, like, ...found.params, ...found.params],
    };
  };
  /**
   * Every word of the search somewhere in the line; or the whole of it in its cari's, where numbers
   * typed after each other are one phone ("0532 555 12 34").
   */
  const matchesSearch = (search: string) => {
    const words = allOf(searchWords(search).map(matchesWord));
    if (!/\d/u.test(search)) return words;
    const card = searchClause("c.search", search);
    return {
      sql: `(${words.sql}) OR account IN (SELECT a.id FROM party_account a
        JOIN party_contact c ON c.id = a.contact_id WHERE ${card.sql})`,
      params: [...words.params, ...card.params],
    };
  };
  const readOnly = (): never =>
    refuse("WRONG_STATUS", "Vade kaynağından gelir; belgesinden değiştirin.");
  const dues: RecordService = {
    list: ({ countLimit, filters, limit, offset, search, sort }) => {
      const today = clock.today();
      const way = sort.direction === "desc" ? "DESC" : "ASC";
      const column = LINE_SORTS[sort.field] ?? sort.field;
      const kinds = inClause("kind", filters["kind"]);
      const isChosenByLine = search !== "" || kinds.sql !== "";
      const where = allOf([
        matchesSearch(search),
        inClause("direction", filters["direction"]),
        kinds.sql === ""
          ? kinds
          : {
              sql: `id IN (SELECT id FROM (${DUE_SQL}) WHERE ${kinds.sql})`,
              params: kinds.params,
            },
        inClause("account", filters["account"]),
        rangeClause("due_date", filters["date"] ?? {}),
        stateClause((filters["state"] ?? []) as readonly DueState[], today),
      ]);
      const orderBy = `${column} ${way}, due_date, id`;
      const lines = { from: `(${DUE_LINE_SQL})`, where };
      // The page's lines are found among the few columns that choose them, then read whole.
      return readFound(data.db, {
        select: "id",
        ...(column === "due_date" && !isChosenByLine
          ? firstByDay(where, orderBy, offset + limit)
          : lines),
        orderBy,
        offset,
        limit,
        // A search and a kind read every line to choose them; without one a count is soon done.
        total: isChosenByLine ? "once" : lines,
        ...(countLimit === undefined ? {} : { countLimit }),
        rows: (ids, marks) =>
          read.all(
            `SELECT ${dueSelect(today)} FROM (${DUE_SQL}) WHERE id IN (${marks})`,
            ...ids
          ),
      });
    },
    get: (id) =>
      read.one(
        `SELECT ${dueSelect(clock.today())} FROM (${DUE_SQL}) WHERE id = ?`,
        id
      ) ?? null,
    save: readOnly,
    remove: readOnly,
  };
  const dueOf = (id: string): DueRow =>
    (dues.get(id) as DueRow | null) ??
    refuse("NOT_FOUND", "Bu vade kapanmış; listeyi yenileyin.", {
      field: "id",
    });

  // --- Tekrarlayanlar ---------------------------------------------------------------------
  /** What was said yes to for the record being run by hand; a run by itself has no one to ask. */
  let accepted: readonly string[] = [];
  const handlers: Readonly<
    Record<RecurringKind, (typeof registry.recurringHandlers)[string]>
  > = {
    // The run itself is the planned payment: it waits in Vadeler until money is written for it.
    payment: () => null,
    expense: ({ occurrence, task }) => {
      const { category, place, vatRate } = templateOf(task);
      const { id } = entryWithin({
        accept: accepted,
        account: place as string,
        kind: "expense",
        category: category as string,
        amount: task.amount as Kurus,
        date: occurrence.date,
        vatRate,
        rate: null,
        partyName: null,
        documentRef: null,
        description: task.name,
      });
      return { type: "treasury.movement", id };
    },
    invoice: ({ occurrence, task }) => {
      const account = party.accounts.get(task.accountId as AccountId);
      if (account === null || account === undefined)
        return refuse("NOT_FOUND", "Cari bulunamadı.", { field: "account" });
      const { id } = documents.createDraft({
        type: "sales_invoice",
        date: occurrence.date,
        dueDate: computeDueDate(occurrence.date, account.dueRule),
        accountId: account.id,
        currency: task.currency,
        lines: [
          {
            description: task.name,
            quantity: ONE,
            unitCode: "C62",
            unitPrice: priceOf(task.amount as Kurus),
            vatRate: (templateOf(task).vatRate as Pct2 | null) ?? vatRate(),
          },
        ],
      });
      return { type: DOCUMENT_SOURCE, id };
    },
  };
  Object.assign(registry.recurringHandlers, handlers);

  const recurringRow = (task: RecurringTask) => {
    const { category, place, vatRate } = templateOf(task);
    const { end, start } = task.rule;
    return {
      id: task.id as string,
      version: task.version,
      created_at: task.createdAt,
      updated_at: task.updatedAt,
      deleted_at: null,
      name: task.name,
      kind: task.kind,
      account: task.accountId,
      category,
      place,
      amount: task.amount,
      vat_rate: vatRate,
      frequency: oftenOf(task.rule),
      start,
      end: end !== undefined && "until" in end ? end.until : null,
      is_active: task.status === "active",
      note: task.note,
      currency: task.currency,
      next_on: task.nextOn,
      state:
        task.status === "paused"
          ? "paused"
          : task.nextOn === null
            ? "ended"
            : task.nextOn <= clock.today()
              ? "stuck"
              : "active",
    };
  };
  const taskOf = (id: string): RecurringTask | undefined =>
    billingSchedule.listRecurringTasks().find((task) => task.id === id);

  /**
   * Writes what is due of the recurring records, each on its own: one that cannot be written (a
   * locked month, a till that holds less) waits and says why, and the others are written. Run by
   * hand, a question is asked of who pressed.
   */
  const runRecurring = (only: string | null, accept: readonly string[]) => {
    const asOf = clock.today();
    let written = 0;
    const refused: { id: string; name: string; message: string }[] = [];
    for (const { id, name, nextOn } of billingSchedule.listRecurringTasks({
      status: "active",
    })) {
      if (nextOn === null || nextOn > asOf || (only !== null && only !== id))
        continue;
      accepted = accept;
      try {
        written += billingSchedule.runRecurringTasks({ asOf, taskIds: [id] })
          .runs.length;
      } catch (error) {
        const refusal = refusalOf(error);
        if (only !== null && refusal.details?.["accept"] !== undefined)
          throw error;
        refused.push({ id, name, message: refusal.message });
      } finally {
        accepted = [];
      }
    }
    return { written, refused };
  };

  const recurring: RecordService = {
    list: ({ filters, limit, offset, search }) => {
      const wanted = uniqueKey(search);
      const among = (name: string, value: string): boolean => {
        const asked = (filters[name] ?? []) as readonly string[];
        return asked.length === 0 || asked.includes(value);
      };
      const rows = billingSchedule
        .listRecurringTasks()
        .map(recurringRow)
        .filter(
          ({ kind, name, state }) =>
            uniqueKey(name).includes(wanted) &&
            among("kind", kind) &&
            among("state", state)
        );
      return { rows: rows.slice(offset, offset + limit), total: rows.length };
    },
    get: (id) => {
      const task = taskOf(id);
      return task === undefined ? null : recurringRow(task);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const kind = value("kind") as RecurringKind;
      const start = value("start") as string;
      const end = (value("end") ?? null) as string | null;
      if (end !== null && end < start)
        refuse("INVALID", "Son gün ilk günden önce olamaz.", { field: "end" });
      const today = clock.today();
      const isActive = value("is_active") !== false;
      const place = (value("place") ?? null) as string | null;
      if (
        kind === "expense" &&
        world.treasury.listAccounts().find((account) => account.id === place)
          ?.currency !== "TRY"
      )
        refuse("INVALID", "Lira cinsinden bir kasa ya da banka seçin.", {
          field: "place",
        });
      const { id: saved } = billingSchedule.saveRecurringTask({
        ...(id === null
          ? {}
          : { id: id as RecurringTaskId, version: version as number }),
        kind,
        name: (value("name") as string).trim(),
        rule: {
          schema: 1,
          ...RULES[value("frequency") as Often],
          start,
          ...(end === null ? {} : { end: { until: end } }),
        },
        accountId: (value("account") ?? null) as AccountId | null,
        amount: value("amount") as Kurus,
        template: {
          category: (value("category") ?? null) as string | null,
          place,
          vatRate: (value("vat_rate") ?? null) as number | null,
        },
        status: isActive ? "active" : "paused",
        note: (value("note") ?? null) as string | null,
        // The days before it was entered, or while it stood still, are not written afterwards.
        ...(isActive && previous?.["is_active"] !== true
          ? { resumeOn: today }
          : {}),
      });
      return saved;
    },
    remove: ({ id, version }) => {
      billingSchedule.removeRecurringTask(id as RecurringTaskId, version);
    },
  };

  // --- Kurallar ---------------------------------------------------------------------------
  const generalRule = (): LateRule | null =>
    billingSchedule.listLateRules().find(({ isGeneral }) => isGeneral) ?? null;
  /** The month's rate that counts now: a dated one goes before the first. */
  const rateNow = ({ ratePct, rates }: LateRule): number =>
    rates.at(-1)?.ratePct ?? ratePct;
  const ruleView = () => {
    const rule = generalRule();
    return {
      version: rule?.version ?? null,
      earlyPct: rule?.earlyPct ?? 0,
      earlyMinDays: rule?.earlyMinDays ?? 0,
      latePct: rule === null ? 0 : rateNow(rule),
      graceDays: rule?.graceDays ?? 0,
    };
  };

  const accountOf = (id: string) =>
    party.accounts.get(id as AccountId) ??
    refuse("NOT_FOUND", "Cari bulunamadı.", { field: "account" });
  const lateCharges = (account: string, asOf: string) => {
    const { currency, id } = accountOf(account);
    const lines = billingSchedule.previewLateCharges({
      accountId: id,
      asOf,
      scope: "account",
    });
    return {
      asOf,
      currency,
      total: lines.reduce((sum, { amount }) => sum + amount, 0),
      lines: lines.map(
        ({ amount, baseId, baseType, daysLate, dueDate, open, reference }) => ({
          baseId,
          baseType,
          daysLate,
          dueDate,
          open,
          reference,
          amount,
        })
      ),
    };
  };
  /** A late charge is taxed as what it is charged on; what has no single rate, at the company's. */
  const vatRateOf = (baseType: string, baseId: string): Pct2 => {
    const rates =
      baseType === DOCUMENT_SOURCE
        ? read.all<{ rate: Pct2 }>(
            `SELECT DISTINCT vat_rate AS rate FROM commercialdocument_line
              WHERE document_id = ? AND deleted_at IS NULL`,
            baseId
          )
        : [];
    return rates.length === 1 ? (rates[0] as { rate: Pct2 }).rate : vatRate();
  };

  const plannedOf = (id: string) => {
    const due = dueOf(id);
    if (due.source_type !== RUN)
      refuse("INVALID", "Bu vade planlı ödeme değil; cariye ödeme yapın.");
    const run = billingSchedule
      .listRecurringRuns()
      .find((each) => each.id === id) as ReturnType<
      typeof billingSchedule.listRecurringRuns
    >[number];
    return {
      due,
      run,
      task: billingSchedule.getRecurringTask(run.taskId),
    };
  };

  const one = z.object({ id: IN.id });
  const pct = z.number().int().min(0).max(10_000);
  const days = z.number().int().min(0).max(365);
  return {
    ...record(
      DUE as never,
      withColumns(withColumns(dues, dueColumns(world)), phoneColumns(world))
    ),
    ...record(
      RECURRING as never,
      withColumns(
        withColumns(recurring, recurringAccounts(world)),
        recurringPlaces(world)
      )
    ),
    ...operationTable(operations, "schedules", {
      // The calendar: what each day brings and takes, in lira.
      "schedules.due.days": operation({
        input: z.object({ from: IN.day, to: IN.day }),
        run: ({ from, to }) =>
          read.all<{
            day: string;
            receivable: number;
            payable: number;
            count: number;
          }>(
            `SELECT due_date AS day, COUNT(*) AS count,
                SUM(CASE direction WHEN 'receivable' THEN open_base ELSE 0 END) AS receivable,
                SUM(CASE direction WHEN 'payable' THEN open_base ELSE 0 END) AS payable
              FROM (${DUE_LINE_SQL}) WHERE due_date BETWEEN ? AND ? GROUP BY due_date ORDER BY due_date`,
            from,
            to
          ),
      }),
      "schedules.postpone": operation({
        input: z.object({
          id: IN.id,
          dueDate: IN.day,
          reason: IN.optionalReason,
        }),
        undo: "Vade ertelendi",
        run: ({ dueDate, id, reason }) => {
          const due = dueOf(id);
          if (due.source_type === CHEQUE_TARGET)
            refuse(
              "INVALID",
              "Çekin ve senedin vadesi üzerinde yazar; iade edip yenisini alın."
            );
          if (dueDate <= due.due_date)
            refuse("INVALID", "Şimdiki vadeden sonraki bir gün seçin.", {
              field: "dueDate",
            });
          billingSchedule.postpone({
            sourceType: due.source_type,
            sourceId: due.source_id,
            currentDueDate: due.due_date,
            dueDate,
            reason,
          });
          // The cari's page, its debtors' list and its statement read the day from the ledger.
          if (due.direction === "receivable")
            party.ledger.setDue({
              movementId: id as MovementId,
              dueOn: dueDate,
            });
          return { id, dueDate };
        },
      }),
      "schedules.planned.pay": operation({
        input: one.extend({
          place: IN.id,
          amount: IN.amount.optional(),
          date: IN.day.optional(),
          rate: z.number().int().positive().nullable().default(null),
          accept: IN.accept,
        }),
        // Taken back from the money's own page; the payment then waits again.
        write: true,
        run: ({ accept, amount, date = clock.today(), id, place, rate }) => {
          const { due, task } = plannedOf(id);
          const { category, vatRate } = templateOf(task);
          return {
            id: entryWithin({
              accept,
              account: place,
              kind: "expense",
              category: category as string,
              amount: amount ?? due.open_amount,
              date,
              vatRate,
              rate,
              partyName: null,
              documentRef: null,
              description: task.name,
              source: { type: RUN, id },
            }).id,
          };
        },
      }),
      "schedules.planned.skip": operation({
        input: one,
        undo: "Planlı ödeme kaldırıldı",
        run: ({ id }) => {
          const { run, task } = plannedOf(id);
          const last = billingSchedule
            .listRecurringRuns({ taskId: task.id })
            .at(-1) as typeof run;
          const { accountId, amount, currency, kind, name, note, rule } = task;
          // The days up to the last one written are never written again.
          billingSchedule.saveRecurringTask({
            id: task.id,
            version: task.version,
            accountId,
            amount,
            currency,
            kind,
            name,
            note,
            rule,
            status: task.status,
            template: task.template,
            resumeOn: addDays(last.planned, 1),
          });
          billingSchedule.undoRecurringRun(id as RecurringRunId, run.version);
          return {};
        },
      }),
      "schedules.recurring.run": operation({
        input: z
          .object({ id: IN.id.nullable().default(null), accept: IN.accept })
          .optional(),
        write: true,
        run: (input) => runRecurring(input?.id ?? null, input?.accept ?? []),
      }),
      "schedules.rule.get": operation({ input: IN.noInput, run: ruleView }),
      "schedules.rule.save": operation({
        input: z.object({
          version: IN.version.nullable(),
          earlyPct: pct,
          earlyMinDays: days,
          latePct: pct,
          graceDays: days,
        }),
        undo: "Vade kuralı",
        run: ({ earlyMinDays, earlyPct, graceDays, latePct, version }) => {
          const today = clock.today();
          const rule = generalRule();
          if (rule !== null && version === null)
            refuse(
              "CONFLICT",
              "Vade kuralı bu arada yazıldı; sayfayı yeniden açıp deneyin."
            );
          billingSchedule.saveLateRule({
            name: GENERAL_RULE,
            isGeneral: true,
            basis: "monthly30",
            earlyPct: earlyPct as Pct2,
            earlyMinDays,
            graceDays,
            ...(rule === null
              ? { ratePct: latePct as Pct2 }
              : {
                  id: rule.id,
                  version: version as number,
                  ratePct: rule.ratePct,
                  startsOn: rule.startsOn,
                  // A new rate counts from tomorrow: the days behind it keep theirs.
                  rates:
                    rateNow(rule) === latePct
                      ? rule.rates
                      : [
                          ...rule.rates.filter(({ from }) => from <= today),
                          {
                            from: addDays(today, 1),
                            ratePct: latePct as Pct2,
                          },
                        ],
                }),
          });
          return ruleView();
        },
      }),
      "schedules.lateCharge.suggest": operation({
        input: z.object({ account: IN.id, asOf: IN.day.optional() }),
        run: ({ account, asOf = clock.today() }) => lateCharges(account, asOf),
      }),
      // A draft the user issues: nothing is charged by itself.
      "schedules.lateCharge.draft": operation({
        input: z.object({ account: IN.id }),
        undo: "Vade farkı faturası taslağı",
        run: ({ account }) => {
          const today = clock.today();
          const { currency, lines } = lateCharges(account, today);
          if (lines.length === 0)
            refuse("INVALID", "Gecikme faizi işleyecek borç yok.");
          const { dueRule, id: accountId } = accountOf(account);
          const { id } = documents.createDraft({
            type: "sales_invoice",
            date: today,
            dueDate: computeDueDate(today, dueRule),
            accountId,
            currency,
            lines: lines.map(
              ({ amount, baseId, baseType, daysLate, reference }) => ({
                description: [
                  "Vade farkı",
                  reference,
                  `${String(daysLate)} gün`,
                ]
                  .filter((part) => part !== "")
                  .join(" · "),
                quantity: ONE,
                unitCode: "C62",
                unitPrice: priceOf(amount),
                vatRate: vatRateOf(baseType, baseId),
              })
            ),
          });
          billingSchedule.applyLateCharges({
            accountId,
            asOf: today,
            scope: "account",
            document: { type: DOCUMENT_SOURCE, id },
          });
          return { id };
        },
      }),
      "schedules.discount.preview": operation({
        input: z.object({ account: IN.id, date: IN.day.optional() }),
        run: ({ account, date = clock.today() }) =>
          billingSchedule
            .previewEarlyDiscounts({
              accountId: accountOf(account).id,
              paidOn: date,
              scope: "account",
            })
            .map(({ baseId, discount, lastDay, open, payable, reference }) => ({
              document: baseId,
              discount,
              lastDay,
              open,
              payable,
              reference,
            })),
      }),
    }),
  };
};

export type { DueRow, DueTotals };
export { dueTotals, lateDuesOf, schedulesModule };
