import type { FieldIssue, JsonValue } from "@handijitcom/data";
import type { SqlConnection, SqlValue } from "@handijitcom/data/sqlite";
import { EngineError } from "@handijitcom/engine-kit";
import type { SearchHit } from "@handijitcom/engine-kit";
import { allOf } from "@handijitcom/engine-kit/sqlite";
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
const noInput = z.object({}).optional();

const IN = {
  id,
  day,
  amount,
  quantity,
  note,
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

/** The engine's own values as a SQL list. */
const quoted = (values: readonly string[]): string =>
  values.map((value) => `'${value}'`).join(", ");

/** A date range of a list's filter. */
const rangeClause = (
  column: string,
  value: unknown
): ReturnType<typeof allOf> => {
  const { from = null, to = null } = (value ?? {}) as {
    from?: string | null;
    to?: string | null;
  };
  return allOf([
    ...(from === null ? [] : [{ sql: `${column} >= ?`, params: [from] }]),
    ...(to === null ? [] : [{ sql: `${column} <= ?`, params: [to] }]),
  ]);
};

export type { BookkeepingRefusal, Reader };
export { createReader, hit, IN, quoted, rangeClause, refuse };
