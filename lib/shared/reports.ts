import { debtorsReport } from "@handijitcom/domain-party";
import type {
  ReportColumn,
  ReportDefinition,
  ReportGroup,
} from "@handijitcom/report";

import {
  ACCOUNT_CURRENCIES,
  ACCOUNT_KINDS,
  PROMISE_PAYING_KINDS,
  PROMISE_STATUSES,
} from "./records/party";

/** Raporlar's headings: the modules that have reports, in order. */
const REPORT_GROUPS: readonly ReportGroup[] = Object.freeze([
  { id: "party", label: "Cari" },
  { id: "catalog", label: "Stok" },
]);

const money = (key: string, label: string): ReportColumn => ({
  key,
  label,
  kind: "money",
  currency: { field: "currency" },
  total: "sum",
  sort: true,
  width: 16,
});
const NAME: ReportColumn = {
  key: "name",
  label: "Cari",
  kind: "text",
  sort: "name_sort",
  width: 32,
};
const PHONE: ReportColumn = {
  key: "phone",
  label: "Telefon",
  kind: "text",
  width: 16,
};
const CURRENCY: ReportColumn = {
  key: "currency",
  label: "Para birimi",
  kind: "text",
  width: 10,
};
const CURRENCY_FILTER = {
  key: "currency",
  label: "Para birimi",
  type: "choice",
  column: "currency",
  options: ACCOUNT_CURRENCIES.map((value) => ({ value, label: value })),
} as const;
const SEARCH_FILTER = {
  key: "search",
  label: "Cari ara",
  type: "search",
  column: "search",
} as const;
const AS_OF_FILTER = {
  key: "as_of",
  label: "Tarih",
  type: "date",
  default: "today",
  required: true,
} as const;

/** A phone as the screens write it (0532 900 00 00); a foreign number stays as it is. */
const phoneSql = (value: string): string =>
  `CASE WHEN ${value} LIKE '+90%' AND length(${value}) = 13 THEN '0' || substr(${value}, 4, 3)
    || ' ' || substr(${value}, 7, 3) || ' ' || substr(${value}, 10, 2)
    || ' ' || substr(${value}, 12, 2) ELSE NULLIF(${value}, '') END`;

/** What a cari is, in words, from its card. */
const KIND_SQL = `CASE c.kind ${ACCOUNT_KINDS.map(
  ({ label, value }) => `WHEN '${value}' THEN '${label}'`
).join(" ")} ELSE '' END`;

/** R02, the other side: whom the company owes, split by how late each open debt is. */
const creditorsReport = (limits: readonly number[]): ReportDefinition => {
  const parts = [...limits, null].map((to, index) => {
    const from = index === 0 ? 1 : (limits[index - 1] as number) + 1;
    return {
      key: `late_${String(index + 1)}`,
      label:
        to === null
          ? `${String(from - 1)} günden çok`
          : `${String(from)}-${String(to)} gün`,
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
          SELECT o.account_id, o.open_amount, m.side, m.date, m.due_date AS due,
            CAST(julianday(?) - julianday(m.due_date) AS INTEGER) AS late
          FROM party_open_item o JOIN party_movement m ON m.id = o.movement_id),
        aged AS (
          SELECT account_id, MIN(CASE WHEN side = 'credit' THEN date END) AS oldest,
            MIN(CASE WHEN side = 'credit' THEN due END) AS due,
            MAX(CASE WHEN side = 'credit' THEN MAX(late, 0) END) AS overdue_days,
            ${open("side = 'debit'", "unapplied")},
            ${open("side = 'credit' AND late <= 0", "not_due")},
            ${parts.map(({ key, test }) => open(`side = 'credit' AND ${test}`, key)).join(", ")}
          FROM open_credit GROUP BY account_id)
        SELECT a.id AS account_id, c.name, c.name_sort, c.search, ${phoneSql("c.phone_e164")} AS phone,
          a.currency, b.credit - b.debit AS balance, aged.*
        FROM party_balance b
        JOIN party_account a ON a.id = b.account_id AND a.deleted_at IS NULL
        JOIN party_contact c ON c.id = a.contact_id AND c.deleted_at IS NULL
        JOIN aged ON aged.account_id = a.id
        WHERE b.credit > b.debit${values["overdue_only"] === true ? " AND aged.overdue_days > 0" : ""}`,
      params: [values["as_of"] as string],
    }),
    rowKey: "account_id",
    columns: [
      NAME,
      PHONE,
      CURRENCY,
      money("balance", "Borcumuz"),
      money("not_due", "Günü gelmemiş"),
      ...parts.map(({ key, label }) => money(key, label)),
      { ...money("unapplied", "Sayılmamış ödeme"), hidden: true },
      { key: "oldest", label: "En eski", kind: "date", sort: true },
      { key: "due", label: "Ödeme günü", kind: "date", sort: true },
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
      AS_OF_FILTER,
      { key: "overdue_only", label: "Yalnız gecikenler", type: "boolean" },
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
  description: "Risk limitini aşan cariler ve limit aşılırken yazılan gerekçe.",
  keywords: "limit kredi risk aşan",
  source: `SELECT a.id AS account_id, c.name, c.name_sort, c.search,
      ${phoneSql("c.phone_e164")} AS phone, a.currency, a.credit_limit AS credit_limit,
      b.debit - b.credit AS balance, b.debit - b.credit - a.credit_limit AS excess,
      (SELECT substr(m.description, instr(m.description, 'Limit aşımı: ') + 13)
        FROM party_movement m WHERE m.account_id = a.id AND m.reversed_by IS NULL
          AND m.reversal_of IS NULL AND instr(m.description, 'Limit aşımı: ') > 0
        ORDER BY m.date DESC, m.id DESC LIMIT 1) AS reason
    FROM party_account a
    JOIN party_contact c ON c.id = a.contact_id AND c.deleted_at IS NULL
    JOIN party_balance b ON b.account_id = a.id
    WHERE a.deleted_at IS NULL AND a.credit_limit IS NOT NULL
      AND b.debit - b.credit > a.credit_limit`,
  rowKey: "account_id",
  columns: [
    NAME,
    PHONE,
    CURRENCY,
    money("credit_limit", "Risk limiti"),
    money("balance", "Güncel borç"),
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
      options: ACCOUNT_KINDS.map(({ label, value }) => ({ value, label })),
    },
    CURRENCY_FILTER,
  ],
  sort: { key: "name", direction: "asc" },
};

/** What counts as the promised money: the live payments from the note's day through the promise's. */
const PROMISED_PAID = `COALESCE((SELECT SUM(m.amount) FROM party_movement m
  JOIN party_account p ON p.id = m.account_id
  WHERE p.contact_id = n.contact_id AND m.currency = n.currency AND m.side = 'credit'
    AND m.kind IN (${PROMISE_PAYING_KINDS.map((kind) => `'${kind}'`).join(", ")})
    AND m.reversed_by IS NULL AND m.reversal_of IS NULL AND m.date >= report_day(n.at)
    AND m.date <= n.promise_date), 0)`;

/** R05: the promises with what came of them; grouped by outcome it says the kept share. */
const PROMISES_REPORT: ReportDefinition = {
  id: "party.promises",
  group: "party",
  title: "Ödeme sözleri",
  description: "Verilen sözler: kim, ne zaman, ne kadar; tutuldu mu.",
  keywords: "söz tutulma oranı tahsilat",
  source: (values) => ({
    sql: `SELECT t.*, CASE t.status ${PROMISE_STATUSES.map(
      ({ label, value }) => `WHEN '${value}' THEN '${label}'`
    ).join(" ")} END AS status_name, 1 AS promise_count FROM (
        SELECT n.id AS note_id, c.name, c.name_sort, c.search, n.currency, n.promise_date AS promised_on,
          n.promise_amount AS amount, ${PROMISED_PAID} AS paid,
          CASE WHEN ${PROMISED_PAID} >= COALESCE(n.promise_amount, 1) THEN 'kept'
            WHEN n.promise_date < ? THEN 'broken' ELSE 'pending' END AS status, n.text AS note
        FROM party_note n JOIN party_contact c ON c.id = n.contact_id AND c.deleted_at IS NULL
        WHERE n.promise_date IS NOT NULL AND n.deleted_at IS NULL) t`,
    params: [values["as_of"] as string],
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
    AS_OF_FILTER,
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
      options: PROMISE_STATUSES.map(({ label, value }) => ({ value, label })),
    },
  ],
  groupings: [
    { key: "status", label: "Duruma göre", columns: ["status_name"] },
  ],
  sort: { key: "promised_on", direction: "desc" },
};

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
const PRODUCT_SEARCH = {
  key: "search",
  label: "Ürün ara",
  type: "search",
  column: "search",
} as const;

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

/** The price list: every active card's sale price and VAT rate. */
const PRICE_REPORT: ReportDefinition = {
  id: "catalog.prices",
  group: "catalog",
  title: "Fiyat listesi",
  description: "Etkin ürün ve hizmetlerin satış fiyatı ve KDV oranı.",
  keywords: "satış fiyat liste",
  source: `SELECT p.id AS product_id, p.code, p.name, p.name_sort, p.search, g.name AS group_name,
      u.symbol AS unit, v.sale_price AS sale_price, p.vat_rate AS vat_rate, p.currency AS currency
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
};

/** R02: the party package's report, its phone and account code said as the engine says them. */
const debtors = (limits: readonly number[]): ReportDefinition => {
  const report = debtorsReport({
    id: "party.debtors",
    group: "party",
    partyLabel: "Cari",
    currencies: ACCOUNT_CURRENCIES,
    dueBy: "terms",
    limits,
  });
  const source = report.source as Exclude<ReportDefinition["source"], string>;
  return {
    ...report,
    source: (values) => {
      const { params, sql } = source(values);
      return {
        params,
        sql: `SELECT d.*, ${phoneSql("d.phone")} AS phone_text FROM (${sql}) d`,
      };
    },
    columns: report.columns.map((column) =>
      column.key === "phone"
        ? { ...column, key: "phone_text" }
        : column.key === "code"
          ? { ...column, label: "Cari kodu" }
          : column
    ),
  };
};

/**
 * The engine's reports (Raporlar) with the aging columns of the settings: the screen, printout
 * and Excel of each come from it.
 */
const reportsOf = (limits: readonly number[]): readonly ReportDefinition[] => [
  debtors(limits),
  creditorsReport(limits),
  RISK_REPORT,
  BALANCES_REPORT,
  PROMISES_REPORT,
  STOCK_REPORT,
  PRICE_REPORT,
];

export { REPORT_GROUPS, reportsOf };
