import type { FieldIssue, JsonValue } from "@handijitcom/data";
import type { SqlConnection, SqlValue } from "@handijitcom/data/sqlite";
import { EngineError } from "@handijitcom/engine-kit";
import type { RecordServiceRow, SearchHit } from "@handijitcom/engine-kit";
import { readPage } from "@handijitcom/engine-kit/sqlite";
import type { Clause } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

/** The refusals of the engine's own rules (engine document section 5). */
type BookkeepingRefusal =
  | "INVALID"
  | "NOT_FOUND"
  | "CONFLICT"
  | "WRONG_STATUS"
  | "PERIOD_LOCKED"
  | "BLOCKED";

/** Throws a refusal; `field` is the one to correct, `details` the facts a page reads. */
const refuse = (
  code: BookkeepingRefusal,
  message: string,
  {
    details = {},
    field,
  }: {
    readonly field?: string;
    readonly details?: Readonly<Record<string, JsonValue>>;
  } = {}
): never => {
  const fields: readonly FieldIssue[] =
    field === undefined ? [] : [{ field, message }];
  throw new EngineError(message, code, { fields, details });
};

/** Reads of the open file. */
type Reader = {
  readonly all: <R>(sql: string, ...params: SqlValue[]) => R[];
  readonly one: <R>(sql: string, ...params: SqlValue[]) => R | undefined;
};

const createReader = (db: SqlConnection): Reader => ({
  all: <R>(sql: string, ...params: SqlValue[]) =>
    db.prepare(sql).all(...params) as R[],
  one: <R>(sql: string, ...params: SqlValue[]) =>
    db.prepare(sql).get(...params) as R | undefined,
});

/** The inputs operations share. */
const id = z.string().min(1).max(200);
const day = z.iso.date("Geçerli bir tarih yazın.");
const amount = z
  .number()
  .int()
  .positive("Tutar sıfırdan büyük olmalı.")
  .max(1e13);
const quantity = z
  .number()
  .int()
  .positive("Miktar sıfırdan büyük olmalı.")
  .max(1e13);
const note = z.string().trim().max(300).default("");
const NO_REASON = "Neden yazılmadı";
/** Why something was done, for who wants to say it: a record that must keep one says it was not. */
const optionalReason = z
  .string()
  .trim()
  .max(300)
  .default("")
  .transform((text) =>
    text === "" ? NO_REASON : text.length < 3 ? `Neden: ${text}` : text
  );
const noInput = z.object({}).optional();
/** The questions the engine asked (`details.accept`) that the user said yes to. */
const accept = z.array(z.string().min(1).max(40)).max(20).default([]);
/**
 * What a bank's own statement says of that bank happened: it is written without a question. Never
 * for the other side of it: a till that would fall below nothing is asked about.
 */
const HAPPENED = ["insufficient_balance", "over_debt"] as const;

/** Refuses with a question: the same input with `word` in `accept` is the yes. */
const ask = (
  accepted: readonly string[],
  word: string,
  question: string | null
): void => {
  if (question !== null && !accepted.includes(word))
    refuse("BLOCKED", question, { details: { accept: word } });
};

const IN = {
  accept,
  id,
  day,
  amount,
  quantity,
  note,
  optionalReason,
  noInput,
  version: z.number().int().min(1),
} as const;

/** A row's title and code for the search. */
const hit = (
  kind: string,
  row: string,
  title: string,
  subtitle: string
): SearchHit => ({
  kind,
  id: row,
  title,
  subtitle,
});

/** The same rows as a list's, asked from the side they are sooner counted. */
type Counted = { readonly from: string; readonly where: Clause };

/** A count that is known already. */
type Known = { readonly count: number; readonly isCapped: boolean };

type Found = Parameters<typeof readPage>[1] & {
  /**
   * How the rows are counted: by the list's own question, no further than its `countLimit` (left
   * out), or `"once"`, together with the page, for a list whose finding is the slow part, or by
   * another question that finds the same rows sooner. One counted before is only said.
   */
  readonly total?: "once" | Counted | Known | undefined;
  /** Reads the rows of these ids whole, in any order (`marks`: their question marks). */
  readonly rows: (
    ids: readonly string[],
    marks: string
  ) => readonly (RecordServiceRow & { readonly id: string })[];
};

type Page = {
  readonly rows: readonly { id: string }[];
  readonly total: number;
  /** The count stopped at the list's `countLimit`: there are more. */
  readonly isTotalCapped?: true;
};

/** What a clause asks, for a `WHERE` of its own: one that asks nothing holds for every row. */
const conditionOf = ({ sql }: Clause): string => (sql === "" ? "1" : sql);

const pageOf = (
  db: SqlConnection,
  query: Parameters<typeof readPage>[1],
  total: Found["total"]
): Page => {
  if (total === undefined) return readPage<{ id: string }>(db, query);
  const { from, limit, offset, orderBy, select, where } = query;
  if (total !== "once") {
    const rows = db
      .prepare(
        `SELECT ${select} FROM ${from} WHERE ${conditionOf(where)} ORDER BY ${orderBy} LIMIT ? OFFSET ?`
      )
      .all(...where.params, limit, offset) as { id: string }[];
    if ("count" in total)
      return {
        rows,
        total: total.count,
        ...(total.isCapped ? { isTotalCapped: true } : {}),
      };
    const { countLimit = -1 } = query;
    const { count } = db
      .prepare(
        `SELECT COUNT(*) AS count FROM (SELECT 1 FROM ${total.from} WHERE ${conditionOf(total.where)} LIMIT ?)`
      )
      .get(
        ...total.where.params,
        countLimit < 0 ? countLimit : countLimit + 1
      ) as { count: number };
    return countLimit >= 0 && count > countLimit
      ? { rows, total: countLimit, isTotalCapped: true }
      : { rows, total: count };
  }
  const rows = db
    .prepare(
      `SELECT ${select}, COUNT(*) OVER () AS found FROM ${from}
        WHERE ${conditionOf(where)} ORDER BY ${orderBy} LIMIT ? OFFSET ?`
    )
    .all(...where.params, limit, offset) as { id: string; found: number }[];
  const [first] = rows;
  // A page past the end has no row to carry the count.
  return first === undefined && offset > 0
    ? readPage<{ id: string }>(db, query)
    : { rows, total: first?.found ?? 0 };
};

/**
 * A page of a list too long to read whole: its ids are found, counted and ordered over the few
 * columns that choose them (`select` names the id), and only the page's own rows are read.
 */
const readFound = (
  db: SqlConnection,
  { rows, total, ...query }: Found
): Omit<Page, "rows"> & { readonly rows: RecordServiceRow[] } => {
  const page = pageOf(db, query, total);
  const ids = page.rows.map(({ id: found }) => found);
  const whole = new Map(
    rows(ids, ids.map(() => "?").join(", ")).map((row) => [row.id, row])
  );
  return {
    rows: ids.map((found) => whole.get(found) as RecordServiceRow),
    total: page.total,
    ...(page.isTotalCapped === true ? { isTotalCapped: true } : {}),
  };
};

/** The engine's own values as a SQL list. */
const quoted = (values: readonly string[]): string =>
  values.map((value) => `'${value}'`).join(", ");

export type { BookkeepingRefusal, Found, Reader };
export {
  ask,
  conditionOf,
  HAPPENED,
  createReader,
  hit,
  IN,
  quoted,
  readFound,
  refuse,
};
