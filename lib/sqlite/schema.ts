import { defineTable } from "@handijitcom/data";
import type { ColumnSpec, TableDefinition } from "@handijitcom/data";
import {
  COMMON_COLUMNS_SQL,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import { settingTable } from "@handijitcom/engine-kit/sqlite";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "bookkeeping", prefix: "bookkeeping_" });

const SETTING = settingTable(ENGINE.prefix);

/**
 * One column written once: its SQL (`$` stands for its name) and its declaration for the store.
 * The table's SQL and its `defineTable` declaration are both made from it, so they never differ.
 */
type Column = { readonly sql: string; readonly spec: ColumnSpec };

const text: Column = {
  sql: "TEXT NOT NULL DEFAULT ''",
  spec: { type: "text" },
};
const required = (longest = 200): Column => ({
  sql: `TEXT NOT NULL CHECK (length($) BETWEEN 1 AND ${longest})`,
  spec: { type: "text" },
});
const optionalText = (check: string): Column => ({
  sql: `TEXT CHECK (${check})`,
  spec: { type: "text", nullable: true },
});
const day: Column = {
  sql: "TEXT NOT NULL CHECK (length($) = 10)",
  spec: { type: "date" },
};
const optionalDay: Column = {
  sql: "TEXT CHECK (length($) = 10)",
  spec: { type: "date", nullable: true },
};
/** `YYYY-MM`. */
const period: Column = {
  sql: "TEXT NOT NULL CHECK (length($) = 7)",
  spec: { type: "text" },
};
const whole = (initial?: number): Column => ({
  sql: `INTEGER NOT NULL${initial === undefined ? "" : ` DEFAULT ${initial}`} CHECK ($ >= 0)`,
  spec: { type: "integer" },
});
/** Money in kuruş; `signed` may be below zero (a balance). */
const money: Column = {
  sql: "INTEGER NOT NULL CHECK ($ >= 0)",
  spec: { type: "integer", scale: "kurus" },
};
const signedMoney: Column = {
  sql: "INTEGER NOT NULL",
  spec: { type: "integer", scale: "kurus" },
};
const optionalMoney = (check: string): Column => ({
  sql: `INTEGER CHECK (${check})`,
  spec: { type: "integer", scale: "kurus", nullable: true },
});
const currency: Column = {
  sql: "TEXT NOT NULL CHECK (length($) BETWEEN 3 AND 8)",
  spec: { type: "text" },
};
const ref = (table: string): Column => ({
  sql: `TEXT NOT NULL REFERENCES ${table} (id)`,
  spec: { type: "id", references: table },
});
const optionalRef = (table: string): Column => ({
  sql: `TEXT REFERENCES ${table} (id)`,
  spec: { type: "id", references: table, nullable: true },
});
const inList = (values: readonly string[]): string =>
  `$ IN (${values.map((value) => `'${value}'`).join(",")})`;
const choice = (values: readonly string[], initial?: string): Column => ({
  sql: `TEXT NOT NULL${initial === undefined ? "" : ` DEFAULT '${initial}'`} CHECK (${inList(values)})`,
  spec: { type: "text" },
});
const optionalChoice = (values: readonly string[]): Column =>
  optionalText(inList(values));

type Table = {
  readonly class: "main" | "ledger";
  readonly columns: Readonly<Record<string, Column>>;
  readonly search?: readonly string[];
  /** Unique among live rows; `where` narrows it further. */
  readonly unique?: readonly {
    readonly columns: readonly string[];
    readonly where?: string;
  }[];
  readonly index?: readonly (readonly string[])[];
  readonly checks?: readonly string[];
};

/** Section 3.1's tables in its order, by the module that writes them. */
const TABLES = {
  // party
  quick_text: {
    class: "main",
    columns: {
      scope: choice(["party_movement", "expense", "collection"]),
      text: required(120),
      side: optionalChoice(["debit", "credit"]),
      default_amount: optionalMoney("$ > 0"),
      currency: optionalText("length($) BETWEEN 3 AND 8"),
      category_id: optionalRef("treasury_category"),
      shortcut: {
        sql: "TEXT NOT NULL DEFAULT '' CHECK (length($) <= 16)",
        spec: { type: "text" },
      },
      sort_order: whole(0),
    },
    search: ["text", "shortcut"],
    unique: [{ columns: ["scope", "shortcut"], where: "shortcut <> ''" }],
    index: [["scope", "sort_order"]],
    checks: ["default_amount IS NULL OR currency IS NOT NULL"],
  },
  reconciliation_letter: {
    class: "main",
    columns: {
      account_id: ref("party_account"),
      as_of: day,
      balance: signedMoney,
      currency,
      response: choice(["pending", "agreed", "disagreed"], "pending"),
      // What the other side says it is: a credit balance is below zero.
      response_amount: {
        sql: "INTEGER",
        spec: { type: "integer", scale: "kurus", nullable: true },
      },
      response_on: optionalDay,
      response_note: text,
    },
    index: [["account_id", "as_of"]],
    checks: ["response <> 'disagreed' OR response_amount IS NOT NULL"],
  },
  // accounting-export
  account_map: {
    class: "main",
    columns: {
      source_type: choice([
        "party_kind",
        "treasury_account",
        "product_group",
        "vat_rate",
        "withholding",
        "document_type",
        "other",
      ]),
      source_code: required(),
      side: choice(["debit", "credit", "both"]),
      accounting_code: required(40),
    },
    unique: [{ columns: ["source_type", "source_code", "side"] }],
  },
  export_run: {
    class: "ledger",
    columns: {
      period,
      file_name: required(),
      file_hash: required(),
      row_count: whole(),
      total_debit: money,
      total_credit: money,
      period_lock_id: optionalRef("access_period_lock"),
    },
    index: [["period"]],
    checks: ["total_debit = total_credit"],
  },
} as const satisfies Readonly<Record<string, Table>>;

/** A table's `CREATE TABLE` with its indexes. */
const sqlOf = (short: string, table: Table): string => {
  const name = `${ENGINE.prefix}${short}`;
  const lines = [
    COMMON_COLUMNS_SQL,
    ...Object.entries(table.columns).map(
      ([column, { sql }]) => `${column} ${sql.replaceAll("$", column)}`
    ),
    ...(table.search === undefined ? [] : [SEARCH_COLUMN_SQL]),
    ...(table.checks ?? []).map((check) => `CHECK (${check})`),
  ];
  return [
    `CREATE TABLE ${name} (\n  ${lines.join(",\n  ")}\n)`,
    ...(table.unique ?? []).map(
      ({ columns, where }, at) =>
        `CREATE UNIQUE INDEX ${name}_u${at + 1}_idx ON ${name} (${columns.join(", ")}) WHERE deleted_at IS NULL${where === undefined ? "" : ` AND ${where}`}`
    ),
    ...(table.index ?? []).map(
      (columns, at) =>
        `CREATE INDEX ${name}_i${at + 1}_idx ON ${name} (${columns.join(", ")})`
    ),
  ]
    .map((statement) => `${statement};`)
    .join("\n");
};

const declared = (short: string, table: Table): TableDefinition =>
  defineTable({
    name: `${ENGINE.prefix}${short}`,
    prefix: ENGINE.prefix,
    class: table.class,
    columns: Object.fromEntries(
      Object.entries(table.columns).map(([column, { spec }]) => [column, spec])
    ),
    ...(table.search === undefined ? {} : { search: table.search }),
  });

/** A table of the engine by its name without the prefix. */
type BookkeepingTableName = "setting" | keyof typeof TABLES;

/**
 * What the engine's own lists read of the packages' tables, each from an index alone: the search
 * and the count of the documents, the documents of the open debts, what a sales report reads of the
 * documents and of their lines, a month's cari movements and a till's standing movements. A book of
 * 500,000 documents answers by them.
 */
const LIST_INDEXES_SQL = `
CREATE INDEX bookkeeping_document_list_idx ON commercialdocument_document
  (date, number, id, type, search, edocument_number, external_ref, movement_id, finalized_at, deleted_at)
  WHERE deleted_at IS NULL;
CREATE INDEX bookkeeping_document_movement_idx ON commercialdocument_document
  (movement_id, type, date, number, id, search, edocument_number, external_ref)
  WHERE deleted_at IS NULL AND movement_id IS NOT NULL;
CREATE INDEX bookkeeping_document_trade_idx ON commercialdocument_document
  (type, date, id, rate, finalized_at) WHERE deleted_at IS NULL;
CREATE INDEX bookkeeping_movement_day_idx ON party_movement (date, source_type, source_id);
CREATE INDEX bookkeeping_money_list_idx ON treasury_movement
  (account_id, date, created_at, id, kind) WHERE reversed_by IS NULL AND reversal_of IS NULL;
CREATE INDEX bookkeeping_line_tax_idx ON commercialdocument_line
  (document_id, vat_rate, withholding_code, base_amount, vat_amount, withholding_amount, quantity, id)
  WHERE deleted_at IS NULL;`;

/**
 * The documents by their amount and by their number, with what the filters ask of each: a page of
 * the list in one of these orders is walked to, whatever it is narrowed by.
 */
const ORDER_INDEXES_SQL = `
CREATE INDEX bookkeeping_document_payable_idx ON commercialdocument_document
  (payable_amount, date, id, type, movement_id, finalized_at, edocument_number, deleted_at)
  WHERE deleted_at IS NULL;
CREATE INDEX bookkeeping_document_number_idx ON commercialdocument_document
  (number, date, id, type, movement_id, finalized_at, edocument_number, deleted_at)
  WHERE deleted_at IS NULL;`;

/**
 * The engine's tables (engine document section 3.1) as one migration step. Until the engine is
 * published this step may change; once a program has shipped, every change is a new step.
 */
const BOOKKEEPING_SCHEMA_V1_SQL = [
  SETTING.step,
  ...Object.entries(TABLES).map(([short, table]) => sqlOf(short, table)),
  LIST_INDEXES_SQL,
].join("\n\n");

/** The declarations of the tables by their short name, for the store. */
const BOOKKEEPING_TABLE = Object.freeze({
  setting: SETTING.table,
  ...Object.fromEntries(
    Object.entries(TABLES).map(([short, table]) => [
      short,
      declared(short, table),
    ])
  ),
}) as Readonly<Record<BookkeepingTableName, TableDefinition>>;

/** The declarations of the tables, for the undo stack, the sample and the backup. */
const BOOKKEEPING_TABLES: readonly TableDefinition[] = Object.freeze(
  Object.values(BOOKKEEPING_TABLE)
);

const SETTING_TABLE = SETTING.table;

export type { BookkeepingTableName };
export {
  BOOKKEEPING_SCHEMA_V1_SQL,
  BOOKKEEPING_TABLE,
  BOOKKEEPING_TABLES,
  ENGINE,
  ORDER_INDEXES_SQL,
  SETTING_TABLE,
};
