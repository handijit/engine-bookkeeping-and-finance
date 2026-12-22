import type { ImportField } from "@handijitcom/data";
import { defineRecord } from "@handijitcom/engine-kit";
import { statementFields } from "@handijitcom/matching";

import { CURRENCY_FIELD, OWN_CURRENCY } from "../currency";

const LINE_STATES = Object.freeze([
  { value: "waiting", label: "Bekliyor" },
  { value: "partial", label: "Eksik eşleşti" },
  { value: "matched", label: "Eşleşti" },
  { value: "ignored", label: "Yok sayıldı" },
] as const);

const text = (label: string) =>
  ({ kind: "text", label, readOnly: true }) as const;

const bank = {
  kind: "ref",
  label: "Banka",
  record: "money_account",
  display: "name",
  table: "treasury_account",
} as const;

/**
 * Ekstre satırı (`reconciliation.line`): a line of the bank's statement, kept by `matching`; its
 * state is worked out from the money movements that name it.
 */
const STATEMENT_LINE = defineRecord({
  id: "statement_line",
  module: "reconciliation",
  class: "main",
  channel: "reconciliation.line",
  terms: { one: "statementLine", many: "statementLine.plural" },
  fields: {
    account: { ...bank, readOnly: true },
    date: { kind: "date", label: "Tarih", readOnly: true },
    description: text("Açıklama"),
    counterparty: text("Karşı taraf"),
    amount: {
      kind: "number",
      label: "Tutar",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    currency: CURRENCY_FIELD,
    state: {
      kind: "choice",
      label: "Durum",
      options: LINE_STATES,
      readOnly: true,
    },
    ignore_reason: text("Yok sayma nedeni"),
  },
  title: "description",
  list: {
    columns: [
      { field: "date" },
      { field: "description", sortable: false },
      { field: "counterparty", sortable: false },
      { field: "amount", sortable: false },
      { field: "state", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "account", label: "Banka", field: "account", kind: "ref" },
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
    ],
  },
  export: {
    columns: [
      "account",
      "date",
      "description",
      "counterparty",
      "amount",
      "currency",
      "state",
      "ignore_reason",
    ],
  },
});

/** Eşleştirme kuralı (`reconciliation.rule`): what a line that says these words is. */
const MATCH_RULE = defineRecord({
  id: "match_rule",
  module: "reconciliation",
  class: "main",
  channel: "reconciliation.rule",
  terms: { one: "matchRule", many: "matchRule.plural" },
  fields: {
    pattern: {
      kind: "text",
      label: "Açıklamada geçen sözcükler",
      required: true,
      maxLength: 200,
      help: "Ekstre açıklamasında hepsi geçiyorsa öneri çıkar: elektrik fatura gibi.",
    },
    account: { ...bank, help: "Boşsa bütün bankalarda." },
    party: {
      kind: "ref",
      label: { term: "account" },
      record: "account",
      display: "name",
      table: "party_account",
      help: "Cari ya da gelir gider türünden birini seçin.",
    },
    category: {
      kind: "ref",
      label: { term: "cashCategory" },
      record: "cash_category",
      display: "name",
      table: "treasury_category",
    },
    note: { kind: "text", label: "Not", maxLength: 300 },
    target_name: text("Ne sayılır"),
    account_name: text("Banka"),
  },
  title: "pattern",
  list: {
    columns: [
      { field: "pattern" },
      { field: "target_name", sortable: false },
      { field: "note", sortable: false },
    ],
    defaultSort: { field: "pattern", direction: "asc" },
    filters: [],
  },
});

/** A column of the statement as a record's field is named: `valueDate` is `value_date`. */
const statementColumn = (field: string): string =>
  field.replaceAll(/[A-Z]/gu, (letter) => `_${letter.toLowerCase()}`);

const STATEMENT_COLUMNS: readonly ImportField[] = statementFields();

/**
 * The statement file as the import wizard reads it: its columns, each with the headings Turkish
 * banks give it. No record of the program: it is never listed.
 */
const STATEMENT_FILE = defineRecord({
  id: "statement_file",
  module: "reconciliation",
  class: "main",
  channel: "reconciliation.file",
  terms: { one: "statementLine", many: "statementLine.plural" },
  fields: Object.fromEntries(
    STATEMENT_COLUMNS.map(({ key, label, required }) => [
      statementColumn(key),
      { kind: "text", label, ...(required === true ? { required } : {}) },
    ])
  ),
  title: "description",
  list: {
    columns: [{ field: "description" }],
    defaultSort: { field: "description", direction: "asc" },
    filters: [],
  },
  import: {
    headers: Object.fromEntries(
      STATEMENT_COLUMNS.map(({ aliases = [], key }) => [
        statementColumn(key),
        [...aliases],
      ])
    ),
  },
} as never);

export {
  LINE_STATES,
  MATCH_RULE,
  statementColumn,
  STATEMENT_COLUMNS,
  STATEMENT_FILE,
  STATEMENT_LINE,
};
