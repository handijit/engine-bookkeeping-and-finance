import type { ReportDefinition } from "@handijitcom/report";

import { MONEY_ACCOUNT_KINDS } from "./records/treasury";
import { CURRENCY, CURRENCY_FILTER, money } from "./report-columns";
import { MONEY_TEXTS } from "./treasury-texts";

const caseOf = (
  column: string,
  labels: readonly (readonly [string, string])[]
): string =>
  `CASE ${column} ${labels
    .map(([value, label]) => `WHEN '${value}' THEN '${label}'`)
    .join(" ")} ELSE '' END`;
const ACCOUNT_KIND = "COALESCE(a.kind_detail, a.kind)";
const KIND_NAME = caseOf(
  ACCOUNT_KIND,
  MONEY_ACCOUNT_KINDS.map(({ label, value }) => [value, label])
);
const MOVEMENT_NAME = caseOf(
  "m.kind",
  Object.entries(MONEY_TEXTS.movementKinds)
);

/** The lines that count: neither taken back nor the line that took one back. */
const STANDING =
  "m.deleted_at IS NULL AND m.reversed_by IS NULL AND m.reversal_of IS NULL";
/** What earns or spends; a transfer, a collection or an opening does neither. */
const EARNING = `('income', 'expense', 'bank_charge', 'fx_difference', 'adjustment', 'commission',
  'count_difference')`;

const SEARCH = {
  key: "search",
  label: "Açıklama ya da belge no",
  type: "search",
  column: "search",
} as const;
const ACCOUNT_KIND_FILTER = {
  key: "account_kind",
  label: "Hesap türü",
  type: "choice",
  column: "account_kind",
  options: MONEY_ACCOUNT_KINDS.map(({ label, value }) => ({ value, label })),
} as const;

/** R06: income and expense by kind and month, in lira. */
const INCOME_EXPENSE: ReportDefinition = {
  id: "treasury.income-expense",
  group: "treasury",
  title: "Gelir ve gider",
  description: "Hangi ay neye ne kadar harcadınız, ne kadar gelir yazdınız.",
  keywords: "masraf kâr zarar kategori ay gider",
  // A correction of a closed day comes off the kind it was written under.
  source: `SELECT t.*, income - expense AS net FROM (
      SELECT m.id, m.date AS day, substr(m.date, 6, 2) || '.' || substr(m.date, 1, 4) AS month,
        substr(m.date, 1, 7) AS month_sort,
        COALESCE(CASE WHEN p.name IS NULL THEN c.name ELSE p.name || ' / ' || c.name END,
          ${MOVEMENT_NAME}) AS category,
        a.name AS account_name, m.description, m.search,
        COALESCE(c.kind, CASE WHEN m.amount > 0 THEN 'income' ELSE 'expense' END) AS way,
        CASE WHEN COALESCE(c.kind, CASE WHEN m.amount > 0 THEN 'income' END) = 'income'
          THEN m.amount_base ELSE 0 END AS income,
        CASE WHEN COALESCE(c.kind, CASE WHEN m.amount > 0 THEN 'income' END) = 'income'
          THEN 0 ELSE -m.amount_base END AS expense
      FROM treasury_movement m JOIN treasury_account a ON a.id = m.account_id
      LEFT JOIN treasury_category c ON c.id = m.category_id
      LEFT JOIN treasury_category p ON p.id = c.parent_id
      WHERE ${STANDING} AND (m.kind IN ${EARNING} OR m.category_id IS NOT NULL)) t`,
  rowKey: "id",
  columns: [
    { key: "day", label: "Tarih", kind: "date", sort: true, width: 12 },
    { key: "month", label: "Ay", kind: "text", sort: "month_sort", width: 10 },
    { key: "category", label: "Gelir gider türü", kind: "text", width: 28 },
    { key: "account_name", label: "Kasa ya da banka", kind: "text", width: 20 },
    { key: "description", label: "Açıklama", kind: "text", width: 32 },
    { key: "income", label: "Gelir", kind: "money", total: "sum", width: 16 },
    { key: "expense", label: "Gider", kind: "money", total: "sum", width: 16 },
    { key: "net", label: "Fark", kind: "money", total: "sum", width: 16 },
  ],
  fields: ["month_sort", "search", "way"],
  filters: [
    {
      key: "period",
      label: "Tarih",
      type: "dateRange",
      column: "day",
      default: "year",
    },
    {
      key: "way",
      label: "Gelir ya da gider",
      type: "choice",
      column: "way",
      options: [
        { value: "income", label: "Gelir" },
        { value: "expense", label: "Gider" },
      ],
    },
    SEARCH,
  ],
  groupings: [
    { key: "month", label: "Ay ve türe göre", columns: ["month", "category"] },
    { key: "category", label: "Türe göre", columns: ["category"] },
  ],
  defaultGrouping: "month",
  sort: { key: "day", direction: "desc" },
};

/** R07: every movement of the tills, banks and cards. */
const MOVEMENTS: ReportDefinition = {
  id: "treasury.movements",
  group: "treasury",
  title: "Kasa ve banka hareketleri",
  description: "Kasaya, bankaya ve karta giren çıkan bütün para.",
  keywords: "kasa defteri banka virman tahsilat ödeme",
  source: `SELECT m.id, m.date AS day, m.created_at, a.name AS account_name, a.id AS account_id,
      ${ACCOUNT_KIND} AS account_kind, ${MOVEMENT_NAME} AS kind_name, m.party_name,
      m.description, m.document_ref, m.search, m.currency,
      CASE WHEN m.amount > 0 THEN m.amount ELSE 0 END AS money_in,
      CASE WHEN m.amount < 0 THEN -m.amount ELSE 0 END AS money_out
    FROM treasury_movement m JOIN treasury_account a ON a.id = m.account_id
    WHERE ${STANDING}`,
  rowKey: "id",
  columns: [
    { key: "day", label: "Tarih", kind: "date", sort: true, width: 12 },
    { key: "account_name", label: "Kasa ya da banka", kind: "text", width: 20 },
    { key: "kind_name", label: "Hareket", kind: "text", width: 18 },
    { key: "party_name", label: "Kime ya da kimden", kind: "text", width: 24 },
    { key: "description", label: "Açıklama", kind: "text", width: 32 },
    { key: "document_ref", label: "Belge no", kind: "text", width: 14 },
    CURRENCY,
    money("money_in", "Giren"),
    money("money_out", "Çıkan"),
  ],
  fields: ["search", "account_kind"],
  filters: [
    {
      key: "period",
      label: "Tarih",
      type: "dateRange",
      column: "day",
      default: "month",
    },
    ACCOUNT_KIND_FILTER,
    CURRENCY_FILTER,
    SEARCH,
  ],
  groupings: [
    {
      key: "account",
      label: "Kasa ve bankaya göre",
      columns: ["account_name", "currency"],
    },
    {
      key: "day",
      label: "Güne göre",
      columns: ["day", "account_name", "currency"],
    },
  ],
  sort: { key: "day", direction: "desc" },
};

/** R07's second part: the closed days with what was counted. */
const DAY_ENDS: ReportDefinition = {
  id: "treasury.day-ends",
  group: "treasury",
  title: "Gün sonları",
  description: "Kapanan günler: olması gereken, sayılan ve aradaki fark.",
  keywords: "kasa sayım açık fazla kapanış",
  source: `SELECT s.id, s.closing_date AS day, s.closed_at, a.name AS account_name, a.currency,
      s.opening_count, s.expected, s.counted, s.difference, s.note
    FROM treasury_session s JOIN treasury_account a ON a.id = s.account_id
    WHERE s.status = 'closed' AND s.deleted_at IS NULL`,
  rowKey: "id",
  columns: [
    { key: "day", label: "Gün", kind: "date", sort: true, width: 12 },
    { key: "account_name", label: "Kasa", kind: "text", width: 20 },
    CURRENCY,
    money("opening_count", "Açılış"),
    money("expected", "Olması gereken"),
    money("counted", "Sayılan"),
    money("difference", "Fark"),
    { key: "note", label: "Not", kind: "text", width: 32 },
  ],
  filters: [
    { key: "period", label: "Gün", type: "dateRange", column: "day" },
    CURRENCY_FILTER,
  ],
  sort: { key: "day", direction: "desc" },
};

/** R14: what is owed on cards, loans and leases, and what is left of their limits. */
const CREDIT: ReportDefinition = {
  id: "treasury.credit",
  group: "treasury",
  title: "Kredi ve kart borçları",
  description: "Kart, kredi ve kiralama borçları, limitler ve kalan limit.",
  keywords: "kredi kartı limit borç faiz leasing",
  source: `SELECT a.id, a.name, ${ACCOUNT_KIND} AS account_kind, ${KIND_NAME} AS kind_name,
      a.currency, MAX(-COALESCE(b.balance, 0), 0) AS debt, a.credit_limit AS credit_limit,
      a.credit_limit + COALESCE(b.balance, 0) AS remaining, d.interest_rate, d.renewal_on
    FROM treasury_account a LEFT JOIN treasury_balance b ON b.account_id = a.id
    LEFT JOIN treasury_credit_detail d ON d.account_id = a.id AND d.deleted_at IS NULL
    WHERE a.deleted_at IS NULL AND a.is_active = 1 AND a.kind IN ('credit_card', 'loan')`,
  rowKey: "id",
  columns: [
    { key: "name", label: "Ad", kind: "text", width: 28 },
    { key: "kind_name", label: "Tür", kind: "text", width: 18 },
    CURRENCY,
    money("debt", "Borç"),
    money("credit_limit", "Limit"),
    money("remaining", "Kalan limit"),
    { key: "interest_rate", label: "Faiz", kind: "pct" },
    { key: "renewal_on", label: "Yenileme günü", kind: "date", sort: true },
  ],
  filters: [CURRENCY_FILTER],
  sort: { key: "debt", direction: "desc" },
};

const TREASURY_REPORTS: readonly ReportDefinition[] = Object.freeze([
  INCOME_EXPENSE,
  MOVEMENTS,
  DAY_ENDS,
  CREDIT,
]);

export { TREASURY_REPORTS };
