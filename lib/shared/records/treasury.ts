import { ACCOUNT_FIELDS } from "@handijitcom/domain-treasury";
import { defineRecord } from "@handijitcom/engine-kit";

import { CURRENCY_FIELD, OWN_CURRENCY, CURRENCY_OPTIONS } from "../currency";

/** Where the company's money stands, or what it is borrowed on. */
const MONEY_ACCOUNT_KINDS = Object.freeze([
  { value: "cash", label: "Kasa" },
  { value: "bank", label: "Banka" },
  { value: "pos", label: "POS" },
  { value: "credit_card", label: "Kredi kartı" },
  { value: "loan", label: "Kredi" },
  { value: "lease", label: "Finansal kiralama" },
] as const);

/** The kinds that hold money; the others hold a debt. */
const MONEY_KINDS: readonly string[] = Object.freeze(["cash", "bank", "pos"]);

const CATEGORY_KINDS = Object.freeze([
  { value: "income", label: "Gelir" },
  { value: "expense", label: "Gider" },
] as const);

/** What a line of the income and expense list is written as. */
const CASH_MOVEMENT_KINDS = Object.freeze([
  { value: "income", label: "Gelir" },
  { value: "expense", label: "Gider" },
  { value: "bank_charge", label: "Banka masrafı" },
] as const);

const MONEY_ACCOUNT_TERM = { term: "moneyAccount" } as const;

/** Kasa, banka, POS, kart, kredi (`treasury.account`): an account of `domain-treasury`. */
const MONEY_ACCOUNT = defineRecord({
  id: "money_account",
  module: "treasury",
  class: "main",
  channel: "treasury.account",
  terms: { one: "moneyAccount", many: "moneyAccount.plural" },
  fields: {
    name: { ...ACCOUNT_FIELDS.name, label: "Ad" },
    kind: { ...ACCOUNT_FIELDS.kind, options: MONEY_ACCOUNT_KINDS },
    currency: {
      ...ACCOUNT_FIELDS.currency,
      options: CURRENCY_OPTIONS,
    },
    opening_balance: {
      ...ACCOUNT_FIELDS.opening_balance,
      currency: OWN_CURRENCY,
      help: "Bugün içindeki para; kart, kredi ve kiralamada bugünkü borç.",
    },
    opening_rate: { ...ACCOUNT_FIELDS.opening_rate, label: "Kur" },
    bank_name: ACCOUNT_FIELDS.bank_name,
    branch: ACCOUNT_FIELDS.branch,
    iban: ACCOUNT_FIELDS.iban,
    account_no: ACCOUNT_FIELDS.account_no,
    credit_limit: { ...ACCOUNT_FIELDS.credit_limit, currency: OWN_CURRENCY },
    interest_rate: {
      kind: "number",
      label: "Faiz oranı",
      scale: "pct2",
      min: 0,
    },
    renewal_on: { kind: "date", label: "Yenileme günü" },
    commission_ppm: ACCOUNT_FIELDS.commission_ppm,
    settlement_days: {
      ...ACCOUNT_FIELDS.settlement_days,
      label: "Paranın bankaya geçme süresi (gün)",
    },
    settlement_account_id: {
      ...ACCOUNT_FIELDS.settlement_account_id,
      label: "Paranın yattığı banka",
      record: "money_account",
    },
    allow_negative: ACCOUNT_FIELDS.allow_negative,
    note: ACCOUNT_FIELDS.note,
    is_active: ACCOUNT_FIELDS.is_active,
    balance: { ...ACCOUNT_FIELDS.balance, currency: OWN_CURRENCY },
    available: {
      kind: "number",
      label: "Kullanılabilir",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "kind", sortable: false },
      { field: "balance" },
      { field: "credit_limit", sortable: false },
      { field: "available", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      {
        id: "active",
        label: "Yalnız kullanımdakiler",
        field: "is_active",
        kind: "boolean",
      },
    ],
  },
  import: {
    key: "name",
    headers: {
      name: ["Hesap adı", "Kasa adı", "Banka hesabı"],
      kind: ["Tür", "Hesap türü"],
      currency: ["Para birimi", "Döviz"],
      opening_balance: ["Açılış bakiyesi", "Bakiye", "Devir"],
      opening_rate: ["Kur"],
      bank_name: ["Banka", "Banka adı"],
      branch: ["Şube"],
      iban: ["IBAN"],
      account_no: ["Hesap no", "Hesap numarası"],
      credit_limit: ["Limit"],
    },
  },
  export: {
    columns: [
      "name",
      "kind",
      "currency",
      "bank_name",
      "branch",
      "iban",
      "account_no",
      "credit_limit",
      "balance",
      "available",
    ],
  },
});

/** Gelir ya da gider türü (`treasury.category`). */
const CASH_CATEGORY = defineRecord({
  id: "cash_category",
  module: "treasury",
  class: "main",
  channel: "treasury.category",
  terms: { one: "cashCategory", many: "cashCategory.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true, maxLength: 80 },
    kind: {
      kind: "choice",
      label: "Gelir ya da gider",
      required: true,
      default: "expense",
      options: CATEGORY_KINDS,
    },
    parent: {
      kind: "ref",
      label: "Üst tür",
      record: "cash_category",
      display: "name",
      table: "treasury_category",
    },
    accounting_code: {
      kind: "text",
      label: "Muhasebe hesap kodu",
      maxLength: 40,
      help: "Mali müşavirinizin bu tür için verdiği kod (770.01).",
    },
    path: { kind: "text", label: "Tam adı", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "path", sortable: false },
      { field: "kind", sortable: false },
      { field: "accounting_code", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [{ id: "kind", label: "Tür", field: "kind", kind: "choice" }],
  },
  export: { columns: ["path", "kind", "accounting_code"] },
});

/** Gelir ya da gider (`treasury.movement`): never changed, only taken back. */
const CASH_MOVEMENT = defineRecord({
  id: "cash_movement",
  module: "treasury",
  class: "main",
  channel: "treasury.movement",
  terms: { one: "cashMovement", many: "cashMovement.plural" },
  fields: {
    account: {
      kind: "ref",
      label: MONEY_ACCOUNT_TERM,
      record: "money_account",
      display: "name",
      table: "treasury_account",
      required: true,
    },
    date: { kind: "date", label: "Tarih", required: true },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "expense",
      options: CASH_MOVEMENT_KINDS,
    },
    category: {
      kind: "ref",
      label: { term: "cashCategory" },
      record: "cash_category",
      display: "name",
      table: "treasury_category",
      required: true,
    },
    amount: {
      kind: "number",
      label: "Tutar",
      scale: "kurus",
      currency: OWN_CURRENCY,
      required: true,
      min: 1,
    },
    vat_rate: { kind: "number", label: "KDV oranı", scale: "pct2", min: 0 },
    rate: {
      kind: "number",
      label: "Kur",
      scale: "rate6",
      min: 1,
      help: "Yalnız dövizli kasa ve bankada.",
    },
    party_name: { kind: "text", label: "Kime ya da kimden", maxLength: 200 },
    document_ref: { kind: "text", label: "Belge no", maxLength: 60 },
    description: { kind: "text", label: "Açıklama", maxLength: 300 },
    account_name: { kind: "text", label: "Kasa ya da banka", readOnly: true },
    category_name: { kind: "text", label: "Gelir gider türü", readOnly: true },
    kind_name: { kind: "text", label: "Hareket", readOnly: true },
    currency: CURRENCY_FIELD,
    money_in: {
      kind: "number",
      label: "Giren",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    money_out: {
      kind: "number",
      label: "Çıkan",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
  },
  title: "description",
  list: {
    columns: [
      { field: "date" },
      { field: "category_name", sortable: false },
      { field: "account_name", sortable: false },
      { field: "description", sortable: false },
      { field: "money_in", sortable: false },
      { field: "money_out", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      {
        id: "account",
        label: MONEY_ACCOUNT_TERM,
        field: "account",
        kind: "ref",
      },
      {
        id: "category",
        label: { term: "cashCategory" },
        field: "category",
        kind: "ref",
      },
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
    ],
  },
  import: {
    headers: {
      account: ["Kasa", "Banka", "Hesap"],
      date: ["Tarih", "İşlem tarihi"],
      kind: ["Tür", "Gelir/Gider"],
      category: ["Kategori", "Gider türü", "Gelir türü"],
      amount: ["Tutar"],
      vat_rate: ["KDV", "KDV %", "KDV oranı"],
      document_ref: ["Belge no", "Fiş no", "Fatura no"],
      description: ["Açıklama"],
    },
  },
  export: {
    columns: [
      "date",
      "kind_name",
      "category_name",
      "account_name",
      "party_name",
      "description",
      "document_ref",
      "vat_rate",
      "money_in",
      "money_out",
      "currency",
    ],
  },
});

export {
  CASH_CATEGORY,
  CASH_MOVEMENT,
  CASH_MOVEMENT_KINDS,
  CATEGORY_KINDS,
  MONEY_ACCOUNT,
  MONEY_ACCOUNT_KINDS,
  MONEY_KINDS,
};
