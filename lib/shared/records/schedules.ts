import { defineRecord } from "@handijitcom/engine-kit";

import { CURRENCY_FIELD, OWN_CURRENCY } from "../currency";

const DUE_DIRECTIONS = Object.freeze([
  { value: "receivable", label: "Tahsil edilecek" },
  { value: "payable", label: "Ödenecek" },
] as const);

const DUE_KINDS = Object.freeze([
  { value: "invoice", label: "Fatura" },
  { value: "opening", label: "Önceki borç" },
  { value: "movement", label: "Cari hareketi" },
  { value: "planned", label: "Planlı ödeme" },
  { value: "cheque", label: "Çek" },
  { value: "promissory_note", label: "Senet" },
] as const);

const DUE_STATES = Object.freeze([
  { value: "overdue", label: "Gecikti" },
  { value: "today", label: "Bugün" },
  { value: "waiting", label: "Bekliyor" },
] as const);

/** Vade (`schedules.due`): what is to be collected or paid, read from the open debts. */
const DUE = defineRecord({
  id: "due",
  module: "schedules",
  class: "main",
  channel: "schedules.due",
  terms: { one: "due", many: "due.plural" },
  fields: {
    due_date: { kind: "date", label: "Vade", readOnly: true },
    direction: {
      kind: "choice",
      label: "Yön",
      options: DUE_DIRECTIONS,
      readOnly: true,
    },
    name: { kind: "text", label: "Cari ya da ödeme", readOnly: true },
    kind: { kind: "choice", label: "Tür", options: DUE_KINDS, readOnly: true },
    reference: { kind: "text", label: "Belge no", readOnly: true },
    description: { kind: "text", label: "Açıklama", readOnly: true },
    account: {
      kind: "ref",
      label: { term: "account" },
      record: "account",
      display: "name",
      table: "party_account",
      readOnly: true,
    },
    date: { kind: "date", label: "Tarih", readOnly: true },
    original_date: { kind: "date", label: "İlk vade", readOnly: true },
    amount: {
      kind: "number",
      label: "Tutar",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    open_amount: {
      kind: "number",
      label: "Kalan",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    contents: { kind: "text", label: "Ne için", readOnly: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
    currency: CURRENCY_FIELD,
    days_late: { kind: "integer", label: "Geciken gün", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      options: DUE_STATES,
      readOnly: true,
    },
  },
  title: "name",
  list: {
    columns: [
      { field: "due_date" },
      { field: "name" },
      { field: "kind", sortable: false },
      { field: "reference", sortable: false },
      { field: "direction", sortable: false },
      { field: "open_amount" },
      { field: "state", sortable: false },
    ],
    defaultSort: { field: "due_date", direction: "asc" },
    filters: [
      { id: "direction", label: "Yön", field: "direction", kind: "choice" },
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      { id: "state", label: "Durum", field: "state", kind: "choice" },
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
      "due_date",
      "direction",
      "name",
      "phone",
      "contents",
      "kind",
      "reference",
      "description",
      "original_date",
      "amount",
      "open_amount",
      "currency",
      "days_late",
      "state",
    ],
  },
});

const RECURRING_KINDS = Object.freeze([
  { value: "payment", label: "Planlı ödeme" },
  { value: "expense", label: "Gider" },
  { value: "invoice", label: "Fatura taslağı" },
] as const);

const FREQUENCIES = Object.freeze([
  { value: "weekly", label: "Her hafta" },
  { value: "monthly", label: "Her ay" },
  { value: "quarterly", label: "Üç ayda bir" },
  { value: "yearly", label: "Her yıl" },
] as const);

const RECURRING_STATES = Object.freeze([
  { value: "active", label: "Sürüyor" },
  { value: "stuck", label: "Yazılamadı" },
  { value: "paused", label: "Durduruldu" },
  { value: "ended", label: "Bitti" },
] as const);

/** Tekrarlayan kayıt (`schedules.recurring`): a task of `domain-billing-schedule`. */
const RECURRING = defineRecord({
  id: "recurring",
  module: "schedules",
  class: "main",
  channel: "schedules.recurring",
  terms: { one: "recurring", many: "recurring.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      maxLength: 200,
      help: "Dükkân kirası, muhasebe ücreti, aylık bakım gibi.",
    },
    kind: {
      kind: "choice",
      label: "Günü gelince",
      required: true,
      default: "payment",
      options: RECURRING_KINDS,
      help: "Planlı ödeme Vadeler sayfasında bekler; gider kasadan ya da bankadan düşer; fatura taslağını siz kesersiniz.",
    },
    account: {
      kind: "ref",
      label: { term: "account" },
      record: "account",
      display: "name",
      table: "party_account",
      required: true,
      visibleWhen: { field: "kind", is: "invoice" },
    },
    category: {
      kind: "ref",
      label: "Gider türü",
      record: "cash_category",
      display: "name",
      table: "treasury_category",
      required: true,
      visibleWhen: { field: "kind", is: ["payment", "expense"] },
    },
    place: {
      kind: "ref",
      label: "Nereden ödenecek",
      record: "money_account",
      display: "name",
      table: "treasury_account",
      required: true,
      visibleWhen: { field: "kind", is: "expense" },
    },
    amount: {
      kind: "number",
      label: "Tutar",
      scale: "kurus",
      currency: OWN_CURRENCY,
      required: true,
      min: 1,
      help: "Faturada KDV hariç, ödeme ve giderde KDV dahil.",
    },
    vat_rate: {
      kind: "number",
      label: "KDV oranı",
      scale: "pct2",
      min: 0,
      max: 10_000,
    },
    frequency: {
      kind: "choice",
      label: "Ne sıklıkta",
      required: true,
      default: "monthly",
      options: FREQUENCIES,
    },
    start: { kind: "date", label: "İlk gün", required: true },
    end: { kind: "date", label: "Son gün" },
    is_active: { kind: "boolean", label: "Sürüyor", default: true },
    note: { kind: "text", label: "Not", maxLength: 500 },
    account_name: {
      kind: "text",
      label: { term: "account" },
      readOnly: true,
    },
    place_name: { kind: "text", label: "Nereden ödeniyor", readOnly: true },
    currency: CURRENCY_FIELD,
    next_on: { kind: "date", label: "Sıradaki gün", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      options: RECURRING_STATES,
      readOnly: true,
    },
  },
  title: "name",
  list: {
    columns: [
      { field: "name", sortable: false },
      { field: "kind", sortable: false },
      { field: "frequency", sortable: false },
      { field: "next_on", sortable: false },
      { field: "amount", sortable: false },
      { field: "state", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      { id: "state", label: "Durum", field: "state", kind: "choice" },
    ],
  },
  export: {
    columns: [
      "name",
      "kind",
      "account_name",
      "place_name",
      "frequency",
      "start",
      "end",
      "next_on",
      "amount",
      "currency",
      "vat_rate",
      "state",
    ],
  },
});

type DueDirection = (typeof DUE_DIRECTIONS)[number]["value"];
type DueState = (typeof DUE_STATES)[number]["value"];
type RecurringKind = (typeof RECURRING_KINDS)[number]["value"];

export type { DueDirection, DueState, RecurringKind };
export {
  DUE,
  DUE_DIRECTIONS,
  DUE_KINDS,
  DUE_STATES,
  FREQUENCIES,
  RECURRING,
  RECURRING_KINDS,
  RECURRING_STATES,
};
