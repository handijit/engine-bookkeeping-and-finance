import { DUE_LINE_SQL } from "@handijitcom/engine-bookkeeping-and-finance";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import type { TestWorld } from "@handijitcom/engine-bookkeeping-and-finance/testing";

type Row = Readonly<Record<string, unknown>> & { readonly account_id: string };
type Due = {
  readonly account: string | null;
  readonly direction: "receivable" | "payable";
  readonly kind: string;
  readonly days_late: number;
  readonly open_amount: number;
};
type Letter = {
  readonly id: string;
  readonly account: string;
  readonly account_name: string;
  readonly as_of: string;
  readonly balance: number;
};

/** Every page of a record's list, one after the other. */
const everyRow = <T>(
  { call }: TestWorld,
  channel: string,
  query: object = {}
): T[] => {
  const rows: T[] = [];
  let cursor: string | null = null;
  do {
    const page: { rows: T[]; nextCursor?: string | null } = call(channel, {
      ...query,
      cursor,
      limit: 200,
    });
    rows.push(...page.rows);
    cursor = page.nextCursor ?? null;
  } while (cursor !== null);
  return rows;
};

/** A debt a cari owes or is owed; a cheque and a planned payment are in no aging report. */
const DEBTS = ["invoice", "opening", "movement"];

const lateOf = (row: Row): number =>
  Object.entries(row).reduce(
    (sum, [key, value]) =>
      key.startsWith("late_") ? sum + (value as number) : sum,
    0
  );

/**
 * Where Vadeler and the two aging reports say different sums of the same cari: what is late, and
 * for the creditors what is not due yet either.
 */
const agingGaps = (host: TestWorld): string[] => {
  const dues = everyRow<Due>(host, "schedules.due:list").filter(({ kind }) =>
    DEBTS.includes(kind)
  );
  const dueOf = (account: string, direction: string, isLate: boolean) =>
    dues
      .filter(
        (due) =>
          due.account === account &&
          due.direction === direction &&
          due.days_late > 0 === isLate
      )
      .reduce((sum, { open_amount: open }) => sum + open, 0);
  const report = (id: string): Row[] =>
    host
      .call<{ rows: { values: Omit<Row, "account_id">; key: string }[] }>(
        "dashboard.report.page",
        { id, request: { limit: 200 } }
      )
      .rows.map(({ key, values }) => ({ ...values, account_id: key }));
  const gap = (row: Row, name: string, said: number, due: number): string[] =>
    said === due
      ? []
      : [`${row.account_id} ${name}: ${String(said)}, Vadeler ${String(due)}`];
  return [
    ...report("party.debtors").flatMap((row) =>
      gap(
        row,
        "late to us",
        lateOf(row),
        dueOf(row.account_id, "receivable", true)
      )
    ),
    ...report("party.creditors").flatMap((row) => [
      ...gap(
        row,
        "late to pay",
        lateOf(row),
        dueOf(row.account_id, "payable", true)
      ),
      ...gap(
        row,
        "to pay later",
        row["not_due"] as number,
        dueOf(row.account_id, "payable", false)
      ),
    ]),
  ];
};

/** The letters (or the one given) whose balance is not that of the lines to their day. */
const letterGaps = (host: TestWorld, only?: string): string[] =>
  everyRow<Letter>(host, "party.letter:list")
    .filter(({ id }) => only === undefined || id === only)
    .flatMap(({ account, account_name: name, as_of: to, balance }) => {
      const { closing } = host.call<{ closing: number }>(
        "party.account.statement",
        { account, to }
      );
      return closing === balance
        ? []
        : [`${name} ${to}: ${String(balance)}, lines ${String(closing)}`];
    });

/**
 * Where a page of Vadeler by the day, which reads the debts on their own day apart from the rest,
 * is not the page of every line put in order.
 */
const duePageGaps = (
  host: TestWorld,
  { data }: BookkeepingWorld,
  today: string
): string[] => {
  const [line] = everyRow<Due>(host, "schedules.due:list");
  const questions = [
    { filters: {}, where: "1" },
    { filters: { direction: ["payable"] }, where: "direction = 'payable'" },
    { filters: { state: ["overdue"] }, where: `due_date < '${today}'` },
    {
      filters: { date: { from: today, to: null }, direction: ["receivable"] },
      where: `due_date >= '${today}' AND direction = 'receivable'`,
    },
    ...(line?.account === undefined || line.account === null
      ? []
      : [
          {
            filters: { account: [line.account] },
            where: `account = '${line.account}'`,
          },
        ]),
  ];
  return questions.flatMap(({ filters, where }) =>
    (["asc", "desc"] as const).flatMap((direction) => {
      const ids = data.db
        .prepare(
          `SELECT id FROM (${DUE_LINE_SQL}) WHERE ${where} ORDER BY due_date ${direction}, id`
        )
        .all()
        .map((row) => (row as { id: string }).id);
      return [0, 3].flatMap((offset) => {
        const page = host.call<{ rows: { id: string }[]; total: number }>(
          "schedules.due:list",
          {
            filters,
            sort: { field: "due_date", direction },
            cursor: String(offset),
            limit: 4,
          }
        );
        const found = page.rows.map(({ id }) => id).join();
        return found === ids.slice(offset, offset + 4).join() &&
          page.total === ids.length
          ? []
          : [`${where} ${direction} from ${offset}: ${found}`];
      });
    })
  );
};

export { duePageGaps, agingGaps, everyRow, letterGaps };
