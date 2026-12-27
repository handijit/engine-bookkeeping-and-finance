import { todayIso, VAT_RATE_SETTING } from "@handijitcom/app-kit";
import { debtorsReport } from "@handijitcom/domain-party";
import type {
  ReportColumn,
  ReportDefinition,
  ReportGroup,
} from "@handijitcom/report";

import { FALLS_DUE, OPEN_DAY, OPEN_FROM } from "./due-sql";
import {
  CURRENCY,
  CURRENCY_FILTER,
  money,
  NAME,
  PHONE,
  phoneSql,
  SEARCH_FILTER,
  withCurrencyLabel,
  choices,
  searchBy,
} from "./report-columns";
import { billingReports, DAILY_REPORT } from "./reports-billing";
import { CHEQUE_REPORTS } from "./reports-cheques";
import { UNMATCHED } from "./reports-reconciliation";
import { duesReport } from "./reports-schedules";
import type { Say } from "./wording";
import { TREASURY_REPORTS } from "./reports-treasury";

import { ACCOUNT_CURRENCIES } from "./currency";
import { RISK_SQL } from "./risk-sql";
import {
  ACCOUNT_KINDS,
  PROMISE_PAYING_KINDS,
  PROMISE_STATUSES,
} from "./records/party";

/** Raporlar's headings: the modules that have reports, in order. */
const REPORT_GROUPS: readonly ReportGroup[] = Object.freeze([
  { id: "dashboard", label: "Genel" },
  { id: "party", label: "Cari" },
  { id: "billing", label: "Fatura" },
  { id: "schedules", label: "Vade" },
  { id: "cheques", label: "Çek ve senet" },
  { id: "treasury", label: "Para" },
  { id: "catalog", label: "Stok" },
]);

/** What a cari is, in words, from its card. */
const KIND_SQL = `CASE c.kind ${ACCOUNT_KINDS.map(
  ({ label, value }) => `WHEN '${value}' THEN '${label}'`
).join(" ")} ELSE '' END`;

/** R02, the other side: whom the company owes, split by how late each open debt is. */
const creditorsReport = (
  limits: readonly number[],
  today: () => string
): ReportDefinition => {
  const parts = [...limits, null].map((to, index) => {
    const from = index === 0 ? 1 : (limits[index - 1] as number) + 1;
    return {
      key: `late_${String(index + 1)}`,
      label:
        to === null
          ? `${String(from - 1)} günden fazla`
          : `${String(from)}–${String(to)} gün gecikmiş`,
      test: `late >= ${String(from)}${to === null ? "" : ` AND late <= ${String(to)}`}`,
    };
  });
  const open = (test: string, name: string): string =>
    `SUM(CASE WHEN ${test} THEN open_amount ELSE 0 END) AS ${name}`;
  return {
    id: "party.creditors",
    group: "party",
    title: "Alacaklılar ve yaşlandırma",
    description: "Kime ne kadar borcunuz var, ödeme günü ne kadar geçti.",
    keywords: "tedarikçi borç ödenecek vade yaşlandırma",
    source: (values) => ({
      sql: `WITH open_credit AS (
          SELECT open.*, CAST(julianday(?) - julianday(open.due) AS INTEGER) AS late
          FROM (SELECT o.account_id, o.open_amount, o.side, o.date,
              CASE WHEN ${FALLS_DUE} THEN ${OPEN_DAY} END AS due
            FROM ${OPEN_FROM}) open),
        aged AS (
          SELECT account_id, MIN(CASE WHEN side = 'credit' THEN date END) AS oldest,
            MIN(CASE WHEN side = 'credit' THEN due END) AS due,
            COALESCE(MAX(CASE WHEN side = 'credit' THEN MAX(late, 0) END), 0) AS overdue_days,
            SUM(CASE side WHEN 'credit' THEN open_amount ELSE -open_amount END) AS balance,
            ${open("side = 'debit'", "unapplied")},
            ${open("side = 'credit' AND due IS NULL", "no_day")},
            ${open("side = 'credit' AND late <= 0", "not_due")},
            ${parts.map(({ key, test }) => open(`side = 'credit' AND ${test}`, key)).join(", ")}
          FROM open_credit GROUP BY account_id)
        SELECT a.id AS account_id, c.name, c.name_sort, c.search, ${phoneSql("c.phone_e164")} AS phone,
          a.currency, aged.*
        FROM aged
        JOIN party_account a ON a.id = aged.account_id AND a.deleted_at IS NULL
        JOIN party_contact c ON c.id = a.contact_id AND c.deleted_at IS NULL
        WHERE aged.balance > 0${values["overdue_only"] === true ? " AND aged.overdue_days > 0" : ""}`,
      params: [today()],
    }),
    rowKey: "account_id",
    columns: [
      NAME,
      PHONE,
      CURRENCY,
      money("balance", "Borcumuz"),
      money("not_due", "Vadesi gelmemiş"),
      // A return and a discount of a customer's: owed, and falling due on no day.
      money("no_day", "Vadesi yok"),
      ...parts.map(({ key, label }) => money(key, label)),
      { ...money("unapplied", "Sayılmamış ödeme"), hidden: true },
      { key: "oldest", label: "En eski", kind: "date", sort: true },
      { key: "due", label: "Vade", kind: "date", sort: true },
      {
        key: "overdue_days",
        label: "Geciken gün",
        kind: "integer",
        sort: true,
      },
    ],
    fields: ["name_sort", "search"],
    filters: [
      SEARCH_FILTER,
      { key: "overdue_only", label: "Yalnız vadesi geçenler", type: "boolean" },
      CURRENCY_FILTER,
    ],
    sort: { key: "balance", direction: "desc" },
  };
};

/** R02's third part: who is over the limit, and the reason the last movement over it gave. */
const RISK_REPORT: ReportDefinition = {
  id: "party.risk",
  group: "party",
  title: "Risk aşımı",
  description:
    "Borcu ile tahsil edilmemiş çek ve senetlerinin toplamı risk limitini aşan cariler; limit aşılırken yazılan gerekçe.",
  keywords: "limit kredi risk aşan",
  source: `SELECT a.account_id, c.name, c.name_sort, c.search,
      ${phoneSql("c.phone_e164")} AS phone, a.currency, a.credit_limit, a.balance, a.papers,
      a.risk - a.credit_limit AS excess,
      (SELECT substr(m.description, instr(m.description, 'Limit aşımı: ') + 13)
        FROM party_movement m WHERE m.account_id = a.account_id AND m.reversed_by IS NULL
          AND m.reversal_of IS NULL AND instr(m.description, 'Limit aşımı: ') > 0
        ORDER BY m.date DESC, m.id DESC LIMIT 1) AS reason
    FROM (${RISK_SQL}) a
    JOIN party_contact c ON c.id = a.contact_id AND c.deleted_at IS NULL
    WHERE a.risk > a.credit_limit`,
  rowKey: "account_id",
  columns: [
    NAME,
    PHONE,
    CURRENCY,
    money("credit_limit", "Risk limiti"),
    money("balance", "Güncel borç"),
    money("papers", "Tahsil edilmemiş evrak"),
    money("excess", "Aşan tutar"),
    { key: "reason", label: "Gerekçe", kind: "text", width: 32 },
  ],
  fields: ["name_sort", "search"],
  filters: [SEARCH_FILTER, CURRENCY_FILTER],
  sort: { key: "excess", direction: "desc" },
};

/** Every cari with its balance (R02's whole list). */
const BALANCES_REPORT: ReportDefinition = {
  id: "party.balances",
  group: "party",
  title: "Cari bakiyeleri",
  description: "Bütün carilerin borcu, alacağı ve son hareketi.",
  keywords: "bakiye borç alacak liste",
  source: `SELECT a.id AS account_id, c.name, c.name_sort, c.search, ${KIND_SQL} AS kind_name,
      c.kind AS kind, ${phoneSql("c.phone_e164")} AS phone, a.currency,
      COALESCE(b.debit, 0) AS debit, COALESCE(b.credit, 0) AS credit,
      MAX(COALESCE(b.debit - b.credit, 0), 0) AS receivable,
      MAX(COALESCE(b.credit - b.debit, 0), 0) AS payable,
      (SELECT MAX(m.date) FROM party_movement m WHERE m.account_id = a.id) AS last_movement
    FROM party_account a
    JOIN party_contact c ON c.id = a.contact_id AND c.deleted_at IS NULL
    LEFT JOIN party_balance b ON b.account_id = a.id
    WHERE a.deleted_at IS NULL`,
  rowKey: "account_id",
  columns: [
    NAME,
    { key: "kind_name", label: "Tür", kind: "text", width: 20 },
    PHONE,
    CURRENCY,
    money("debit", "Toplam borç"),
    money("credit", "Toplam alacak"),
    money("receivable", "Bize borcu"),
    money("payable", "Bizim borcumuz"),
    { key: "last_movement", label: "Son hareket", kind: "date", sort: true },
  ],
  fields: ["name_sort", "search", "kind"],
  filters: [
    SEARCH_FILTER,
    {
      key: "kind",
      label: "Tür",
      type: "choice",
      column: "kind",
      options: choices(ACCOUNT_KINDS),
    },
    CURRENCY_FILTER,
  ],
  sort: { key: "name", direction: "asc" },
};

/**
 * What counts as the promised money: the live payments from the note's day through the promise's.
 * An account that is gone has none; saying so lets SQLite find a contact's accounts by their index.
 */
const PROMISED_PAID = `COALESCE((SELECT SUM(m.amount) FROM party_movement m
  JOIN party_account p ON p.id = m.account_id
  WHERE p.contact_id = n.contact_id AND p.deleted_at IS NULL AND m.currency = n.currency AND m.side = 'credit'
    AND m.kind IN (${PROMISE_PAYING_KINDS.map((kind) => `'${kind}'`).join(", ")})
    AND m.reversed_by IS NULL AND m.reversal_of IS NULL AND m.date >= report_day(n.at)
    AND m.date <= n.promise_date), 0)`;

/** R05: the promises with what came of them; grouped by outcome it says the kept share. */
const promisesReport = (today: () => string): ReportDefinition => ({
  id: "party.promises",
  group: "party",
  title: "Ödeme sözleri",
  description: "Verilen sözler: kim, ne zaman, ne kadar; tutuldu mu.",
  keywords: "söz tutulma oranı tahsilat",
  source: () => ({
    sql: `SELECT t.*, CASE t.status ${PROMISE_STATUSES.map(
      ({ label, value }) => `WHEN '${value}' THEN '${label}'`
    ).join(" ")} END AS status_name, 1 AS promise_count FROM (
        SELECT n.id AS note_id, c.name, c.name_sort, c.search, n.currency, n.promise_date AS promised_on,
          n.promise_amount AS amount, ${PROMISED_PAID} AS paid,
          CASE WHEN ${PROMISED_PAID} >= COALESCE(n.promise_amount, 1) THEN 'kept'
            WHEN n.promise_date < ? THEN 'broken' ELSE 'pending' END AS status, n.text AS note
        FROM party_note n JOIN party_contact c ON c.id = n.contact_id AND c.deleted_at IS NULL
        WHERE n.promise_date IS NOT NULL AND n.deleted_at IS NULL) t`,
    params: [today()],
  }),
  rowKey: "note_id",
  columns: [
    NAME,
    { key: "promised_on", label: "Söz tarihi", kind: "date", sort: true },
    CURRENCY,
    money("amount", "Söz verilen"),
    money("paid", "Ödenen"),
    { key: "status_name", label: "Durum", kind: "text", width: 14 },
    { key: "note", label: "Not", kind: "text", width: 32 },
    {
      key: "promise_count",
      label: "Söz sayısı",
      kind: "integer",
      total: "sum",
      hidden: true,
    },
  ],
  fields: ["name_sort", "search", "status"],
  filters: [
    SEARCH_FILTER,
    {
      key: "period",
      label: "Söz tarihi",
      type: "dateRange",
      column: "promised_on",
    },
    {
      key: "status",
      label: "Durum",
      type: "choice",
      column: "status",
      options: choices(PROMISE_STATUSES),
    },
  ],
  groupings: [
    { key: "status", label: "Duruma göre", columns: ["status_name"] },
  ],
  sort: { key: "promised_on", direction: "desc" },
});

const STOCK_FROM = `FROM product_product p
    JOIN product_variant v ON v.product_id = p.id AND v.deleted_at IS NULL
    JOIN product_unit u ON u.id = p.base_unit_id
    LEFT JOIN product_group g ON g.id = p.group_id`;
const PRODUCT_COLUMNS: readonly ReportColumn[] = [
  { key: "code", label: "Stok kodu", kind: "code", width: 14 },
  {
    key: "name",
    label: "Ürün",
    kind: "text",
    sort: "name_sort",
    width: 32,
  },
  { key: "group_name", label: "Grup", kind: "text", width: 18 },
];
const PRODUCT_SEARCH = searchBy("Ürün ara");

/** R13: what is in stock, at its average cost, and what is below its critical level. */
const STOCK_REPORT: ReportDefinition = {
  id: "catalog.stock",
  group: "catalog",
  title: "Stok durumu",
  description: "Eldeki miktar, ortalama maliyet, stok değeri ve kritik seviye.",
  keywords: "envanter kritik maliyet değer",
  source: `SELECT p.id AS product_id, p.code, p.name, p.name_sort, p.search, g.name AS group_name,
      u.symbol AS unit, u.decimals AS decimals, COALESCE(t.visible_quantity, 0) AS on_hand,
      COALESCE(k.avg_cost, 0) AS average_cost, COALESCE(t.visible_value, 0) AS stock_value,
      (SELECT SUM(i.min_qty) FROM stock_item_policy i WHERE i.variant_id = v.id
        AND i.deleted_at IS NULL) AS critical,
      CASE WHEN COALESCE(t.visible_quantity, 0) < COALESCE((SELECT SUM(i.min_qty)
        FROM stock_item_policy i WHERE i.variant_id = v.id AND i.deleted_at IS NULL), 0)
        THEN 1 ELSE 0 END AS is_critical
    ${STOCK_FROM}
    LEFT JOIN stock_item_total t ON t.variant_id = v.id
    LEFT JOIN stock_item_cost k ON k.variant_id = v.id
    WHERE p.deleted_at IS NULL AND p.track_stock = 1`,
  rowKey: "product_id",
  columns: [
    ...PRODUCT_COLUMNS,
    {
      key: "on_hand",
      label: "Stok",
      kind: "quantity",
      unit: { field: "unit" },
      decimals: { field: "decimals" },
      sort: true,
    },
    {
      key: "critical",
      label: "Kritik seviye",
      kind: "quantity",
      unit: { field: "unit" },
      decimals: { field: "decimals" },
    },
    { key: "average_cost", label: "Ortalama maliyet", kind: "price" },
    {
      key: "stock_value",
      label: "Stok değeri",
      kind: "money",
      total: "sum",
      sort: true,
    },
  ],
  fields: ["name_sort", "search", "unit", "decimals", "is_critical"],
  filters: [
    PRODUCT_SEARCH,
    {
      key: "critical",
      label: "Yalnız kritik altı",
      type: "boolean",
      column: "is_critical",
    },
  ],
  sort: { key: "name", direction: "asc" },
};

/** The price list: every active card's sale price and the VAT rate it is sold at. */
const priceReport = (vatRate: number): ReportDefinition => ({
  id: "catalog.prices",
  group: "catalog",
  title: "Fiyat listesi",
  description: "Kullanımdaki ürün ve hizmetlerin satış fiyatı ve KDV oranı.",
  keywords: "satış fiyat liste",
  source: `SELECT p.id AS product_id, p.code, p.name, p.name_sort, p.search, g.name AS group_name,
      u.symbol AS unit, v.sale_price AS sale_price, COALESCE(p.vat_rate, (SELECT CAST(value_json AS INTEGER)
        FROM bookkeeping_setting WHERE key = '${VAT_RATE_SETTING}'), ${String(vatRate)}) AS vat_rate,
      p.currency AS currency
    ${STOCK_FROM}
    WHERE p.deleted_at IS NULL AND p.status = 'active'`,
  rowKey: "product_id",
  columns: [
    ...PRODUCT_COLUMNS,
    { key: "unit", label: "Birim", kind: "text", width: 10 },
    {
      key: "sale_price",
      label: "Satış fiyatı",
      kind: "price",
      currency: { field: "currency" },
      sort: true,
    },
    { key: "vat_rate", label: "KDV", kind: "pct" },
  ],
  fields: ["name_sort", "search", "currency"],
  filters: [PRODUCT_SEARCH],
  sort: { key: "name", direction: "asc" },
});

/** R02: the party package's report, its account code said as the engine says it. */
const debtors = (
  limits: readonly number[],
  today: () => string
): ReportDefinition => {
  const report = debtorsReport({
    id: "party.debtors",
    group: "party",
    partyLabel: "Cari",
    currencies: ACCOUNT_CURRENCIES,
    dueBy: "terms",
    limits,
    today,
  });
  return {
    ...report,
    columns: report.columns.map((column) =>
      column.key === "code" ? { ...column, label: "Cari kodu" } : column
    ),
  };
};

/**
 * The engine's reports (Raporlar) with the aging columns of the settings: the screen, printout
 * and Excel of each come from it. A report of how things stand asks for no day: it is of `today`,
 * the company's.
 */
const reportsOf = (
  limits: readonly number[],
  vatRate: number,
  today: () => string = todayIso,
  say: Say = (text) => text
): readonly ReportDefinition[] =>
  [
    DAILY_REPORT,
    debtors(limits, today),
    creditorsReport(limits, today),
    RISK_REPORT,
    BALANCES_REPORT,
    promisesReport(today),
    ...billingReports(today),
    duesReport(today, say),
    ...CHEQUE_REPORTS,
    ...TREASURY_REPORTS,
    UNMATCHED,
    STOCK_REPORT,
    priceReport(vatRate),
  ].map(withCurrencyLabel);

export { REPORT_GROUPS, reportsOf };
