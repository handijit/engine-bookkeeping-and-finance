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
const optionalText = (check?: string): Column => ({
  sql: `TEXT${check === undefined ? "" : ` CHECK (${check})`}`,
  spec: { type: "text", nullable: true },
});
const optionalInstant: Column = {
  sql: "TEXT",
  spec: { type: "instant", nullable: true },
};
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
const anyId: Column = { sql: "TEXT NOT NULL", spec: { type: "id" } };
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
const optionalMoney = (check = "$ >= 0"): Column => ({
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
  readonly class: "main" | "ledger" | "derived";
  readonly columns: Readonly<Record<string, Column>>;
  /** The primary key of a table without the common columns (`derived`). */
  readonly key?: readonly string[];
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
      kind: choice(["balance", "ba", "bs"]),
      as_of: day,
      period: optionalText("length($) = 7"),
      balance: signedMoney,
      currency,
      document_count: {
        sql: "INTEGER CHECK ($ >= 0)",
        spec: { type: "integer", nullable: true },
      },
      total_base: optionalMoney(),
      printed_at: optionalInstant,
      response: choice(["pending", "agreed", "disagreed"], "pending"),
      // What the other side says it is: a credit balance is below zero.
      response_amount: {
        sql: "INTEGER",
        spec: { type: "integer", scale: "kurus", nullable: true },
      },
      response_on: optionalDay,
      response_note: text,
      attachment_hash: optionalText(),
    },
    index: [["account_id", "as_of"]],
    checks: [
      "kind = 'balance' OR period IS NOT NULL",
      "response <> 'disagreed' OR response_amount IS NOT NULL",
    ],
  },
  // schedules
  due_item: {
    class: "derived",
    key: ["source_type", "source_id"],
    columns: {
      source_type: required(),
      source_id: anyId,
      direction: choice(["receivable", "payable"]),
      kind: choice([
        "invoice",
        "movement",
        "cheque",
        "note",
        "installment",
        "credit",
        "lease",
        "card",
        "tax",
        "rent",
        "planned",
        "other",
      ]),
      account_id: optionalRef("party_account"),
      contact_id: optionalRef("party_contact"),
      reference: text,
      description: text,
      due_date: day,
      effective_date: day,
      amount: money,
      currency,
      amount_base: money,
      open_amount: money,
      open_base: money,
      status: choice(["waiting", "partial", "closed", "overdue", "postponed"]),
    },
    index: [
      ["effective_date"],
      ["status", "effective_date"],
      ["account_id"],
      ["contact_id"],
    ],
    checks: ["open_amount <= amount", "open_base <= amount_base"],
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
    ...(table.key === undefined ? [COMMON_COLUMNS_SQL] : []),
    ...Object.entries(table.columns).map(
      ([column, { sql }]) => `${column} ${sql.replaceAll("$", column)}`
    ),
    ...(table.search === undefined ? [] : [SEARCH_COLUMN_SQL]),
    ...(table.key === undefined
      ? []
      : [`PRIMARY KEY (${table.key.join(", ")})`]),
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
    ...(table.key === undefined ? {} : { key: table.key }),
    ...(table.search === undefined ? {} : { search: table.search }),
  });

/** A table of the engine by its name without the prefix. */
type BookkeepingTableName = "setting" | keyof typeof TABLES;

/**
 * The engine's tables (engine document section 3.1) as one migration step. Until the engine is
 * published this step may change; once a program has shipped, every change is a new step.
 */
const BOOKKEEPING_SCHEMA_V1_SQL = [
  SETTING.step,
  ...Object.entries(TABLES).map(([short, table]) => sqlOf(short, table)),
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
  SETTING_TABLE,
};
