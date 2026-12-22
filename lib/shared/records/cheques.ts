import type {
  ChequeDirection,
  ChequeKind,
  ChequeStatus,
} from "@handijitcom/domain-treasury";
import { defineRecord } from "@handijitcom/engine-kit";

import { CURRENCY_FIELD, OWN_CURRENCY } from "../currency";
import { MONEY_TEXTS } from "../treasury-texts";

const optionsOf = <T extends string>(
  words: Readonly<Record<T, string>>
): readonly { readonly value: T; readonly label: string }[] =>
  Object.freeze(
    (Object.entries(words) as [T, string][]).map(([value, label]) => ({
      value,
      label,
    }))
  );

const CHEQUE_KINDS = optionsOf<ChequeKind>(MONEY_TEXTS.chequeKinds);
const CHEQUE_DIRECTIONS = optionsOf<ChequeDirection>(
  MONEY_TEXTS.chequeDirections
);
const CHEQUE_STATES = optionsOf<ChequeStatus>(MONEY_TEXTS.chequeStatuses);

/**
 * Whose paper it is, in SQL (`paper` its table): the name written on it, else the cari that gave
 * it (the field is left empty for the cari's own). A paper the company gave has none to name.
 */
const drawerSql = (paper: string): string =>
  `COALESCE(NULLIF(${paper}.drawer_name, ''),
    CASE WHEN ${paper}.direction = 'received' THEN ${paper}.party_name END)`;

/** What a file kept beside a cheque (its picture) points at. */
const CHEQUE_TARGET = "treasury.cheque";

/** The cheques still to be paid: to the company, or by it. */
const WAITING_CHEQUES: Readonly<
  Record<ChequeDirection, readonly ChequeStatus[]>
> = Object.freeze({
  received: [
    "in_portfolio",
    "sent_for_collection",
    "pledged",
    "endorsement_returned",
  ],
  issued: ["issued"],
});
/** Dishonoured, and not paid since. */
const DISHONOURED: readonly ChequeStatus[] = Object.freeze([
  "bounced",
  "in_follow_up",
]);

const text = (label: string) =>
  ({ kind: "text", label, readOnly: true }) as const;
const day = (label: string) =>
  ({ kind: "date", label, readOnly: true }) as const;

/** Çek ve senet (`cheques.cheque`): a cheque of `domain-treasury`; it changes by its steps. */
const CHEQUE = defineRecord({
  id: "cheque",
  module: "cheques",
  class: "main",
  channel: "cheques.cheque",
  terms: { one: "cheque", many: "cheque.plural" },
  fields: {
    number: text("Evrak no"),
    kind: {
      kind: "choice",
      label: "Tür",
      options: CHEQUE_KINDS,
      readOnly: true,
    },
    direction: {
      kind: "choice",
      label: "Yön",
      options: CHEQUE_DIRECTIONS,
      readOnly: true,
    },
    account: {
      kind: "ref",
      label: { term: "account" },
      record: "account",
      display: "name",
      table: "party_account",
      readOnly: true,
    },
    party_name: text("Cari adı"),
    drawer: text("Keşideci ya da borçlu"),
    bank: text("Banka"),
    branch: text("Şube"),
    due_date: day("Vade"),
    amount: {
      kind: "number",
      label: "Tutar",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    currency: CURRENCY_FIELD,
    place: text("Yer"),
    status: {
      kind: "choice",
      label: "Durum",
      options: CHEQUE_STATES,
      readOnly: true,
    },
    note: text("Not"),
  },
  title: "number",
  list: {
    columns: [
      { field: "number" },
      { field: "kind", sortable: false },
      { field: "party_name", sortable: false },
      { field: "due_date" },
      { field: "amount" },
      { field: "place", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "due_date", direction: "asc" },
    filters: [
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      { id: "direction", label: "Yön", field: "direction", kind: "choice" },
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      { id: "date", label: "Vade", field: "due_date", kind: "date-range" },
      {
        id: "account",
        label: { term: "account" },
        field: "account",
        kind: "ref",
      },
    ],
  },
  export: {
    columns: [
      "number",
      "kind",
      "direction",
      "party_name",
      "drawer",
      "bank",
      "branch",
      "due_date",
      "amount",
      "currency",
      "place",
      "status",
      "note",
    ],
  },
});

export {
  CHEQUE,
  CHEQUE_DIRECTIONS,
  CHEQUE_KINDS,
  CHEQUE_STATES,
  CHEQUE_TARGET,
  DISHONOURED,
  drawerSql,
  WAITING_CHEQUES,
};
