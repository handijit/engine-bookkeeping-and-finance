import { COMMERCIAL_DOCUMENT_TEXTS } from "@handijitcom/domain-commercial-document";
import type { ReportColumn, ReportDefinition } from "@handijitcom/report";

import { DISPATCH_INVOICED, DOCUMENT_VOID } from "./document-sql";
import { MONEY_COUNTS, MONEY_FROM, MONEY_KIND } from "./money-sql";
import {
  DISPATCH_TYPES,
  DOCUMENT_TYPES,
  INVOICE_WITHIN,
  SUPPLIER_TYPES,
} from "./records/billing";
import { caseOf, CURRENCY, CURRENCY_FILTER, money } from "./report-columns";

const quoted = (values: readonly string[]): string =>
  values.map((value) => `'${value}'`).join(", ");

const TYPE_NAME = caseOf(
  "doc.type",
  DOCUMENT_TYPES.map(({ label, value }) => [value, label])
);
const UNIT_NAME = caseOf(
  "l.unit_code",
  Object.entries(COMMERCIAL_DOCUMENT_TEXTS.print.units)
);
const NUMBER = `CASE WHEN doc.type IN (${quoted(SUPPLIER_TYPES)})
  THEN COALESCE(doc.external_ref, doc.number) ELSE doc.number END`;
const MONTH = (day: string): string =>
  `substr(${day}, 6, 2) || '.' || substr(${day}, 1, 4)`;

/** What is sold and what is bought; a return comes off its own side. */
const SOLD: readonly string[] = ["sales_invoice", "freelance_receipt"];
const BOUGHT: readonly string[] = ["purchase_invoice", "expense_voucher"];
const TRADED = [...SOLD, "sales_return", ...BOUGHT, "purchase_return"];
const IS_SALE = `doc.type IN (${quoted([...SOLD, "sales_return"])})`;
const SIGN = `CASE WHEN doc.type IN ('sales_return', 'purchase_return') THEN -1 ELSE 1 END`;
/** An issued document that stands. */
const STANDING = `doc.deleted_at IS NULL AND doc.finalized_at IS NOT NULL AND NOT ${DOCUMENT_VOID}`;
/** A line's amount in lira, at the document's own rate. */
const inLira = (column: string): string =>
  `CAST(ROUND(${column} * COALESCE(doc.rate, 1000000) / 1000000.0) AS INTEGER)`;

const lira = (key: string, label: string): ReportColumn => ({
  key,
  label,
  kind: "money",
  total: "sum",
  sort: true,
  width: 16,
});
const DAY: ReportColumn = {
  key: "day",
  label: "Tarih",
  kind: "date",
  sort: true,
  width: 12,
};
const MONTH_COLUMN: ReportColumn = {
  key: "month",
  label: "Ay",
  kind: "text",
  sort: "month_sort",
  width: 10,
};
const TYPE_COLUMN: ReportColumn = {
  key: "type_name",
  label: "Belge türü",
  kind: "text",
  width: 20,
};
const NUMBER_COLUMN: ReportColumn = {
  key: "number",
  label: "Belge no",
  kind: "code",
  width: 18,
};
const PARTY: ReportColumn = {
  key: "party_name",
  label: "Cari",
  kind: "text",
  width: 28,
};
const SEARCH = {
  key: "search",
  label: "Cari ya da belge no",
  type: "search",
  column: "search",
} as const;
const PERIOD = {
  key: "period",
  label: "Tarih",
  type: "dateRange",
  column: "day",
} as const;

/** R08: what was sold and bought, by product, cari or month, without VAT and in lira. */
const TRADE: ReportDefinition = {
  id: "billing.trade",
  group: "billing",
  title: "Satış ve alış",
  description:
    "Ne sattınız, ne aldınız: aya, cariye ya da ürüne göre, KDV hariç.",
  keywords: "ciro fatura ürün müşteri tedarikçi ay iade",
  source: `SELECT l.id, doc.date AS day, ${MONTH("doc.date")} AS month,
      substr(doc.date, 1, 7) AS month_sort, ${TYPE_NAME} AS type_name, ${NUMBER} AS number,
      doc.party_name, doc.search, l.description AS item_name, ${UNIT_NAME} AS unit_name,
      ${SIGN} * l.quantity AS quantity, CASE WHEN ${IS_SALE} THEN 'sale' ELSE 'purchase' END AS way,
      CASE WHEN ${IS_SALE} THEN ${SIGN} * ${inLira("l.base_amount")} ELSE 0 END AS sold,
      CASE WHEN ${IS_SALE} THEN 0 ELSE ${SIGN} * ${inLira("l.base_amount")} END AS bought
    FROM commercialdocument_document doc
    JOIN commercialdocument_line l ON l.document_id = doc.id AND l.deleted_at IS NULL
    WHERE doc.type IN (${quoted(TRADED)}) AND ${STANDING}`,
  rowKey: "id",
  columns: [
    DAY,
    MONTH_COLUMN,
    TYPE_COLUMN,
    NUMBER_COLUMN,
    PARTY,
    { key: "item_name", label: "Ürün ya da hizmet", kind: "text", width: 32 },
    { key: "quantity", label: "Miktar", kind: "quantity", aggregate: "sum" },
    { key: "unit_name", label: "Birim", kind: "text", width: 10 },
    lira("sold", "Satış"),
    lira("bought", "Alış"),
  ],
  fields: ["month_sort", "search", "way"],
  filters: [
    { ...PERIOD, default: "year" },
    {
      key: "way",
      label: "Satış ya da alış",
      type: "choice",
      column: "way",
      options: [
        { value: "sale", label: "Satış" },
        { value: "purchase", label: "Alış" },
      ],
    },
    SEARCH,
  ],
  groupings: [
    { key: "month", label: "Aya göre", columns: ["month"] },
    { key: "party", label: "Cariye göre", columns: ["party_name"] },
    {
      key: "item",
      label: "Ürüne göre",
      columns: ["item_name", "unit_name"],
    },
  ],
  defaultGrouping: "month",
  sort: { key: "day", direction: "desc" },
};

/** An expense's VAT is the company's; one taken back gives it back. */
const SPENT_SIGN = "(CASE WHEN m.amount < 0 THEN 1 ELSE -1 END)";

/**
 * R09: VAT by rate and withholding. A return stands on its own row and an expense written with its
 * VAT counts, so the accountant reads the declaration's lines from it.
 */
const VAT: ReportDefinition = {
  id: "billing.vat",
  group: "billing",
  title: "KDV özeti",
  description:
    "Ay ay KDV: oran ve tevkifata göre matrah, KDV ve tevkif edilen tutar.",
  keywords: "beyanname matrah tevkifat hesaplanan indirilecek vergi",
  source: `SELECT t.*, vat - withheld AS net_vat FROM (
      SELECT l.id, doc.date AS day, ${MONTH("doc.date")} AS month,
        substr(doc.date, 1, 7) AS month_sort, ${TYPE_NAME} AS type_name, ${NUMBER} AS number,
        doc.party_name, doc.search, l.vat_rate,
        CASE WHEN l.withholding_code IS NULL THEN '' ELSE COALESCE((
            SELECT x.numerator || '/' || x.denominator || ' ' FROM commercialdocument_tax x
            WHERE x.document_id = doc.id AND x.tax_type = 'tevkifat' AND x.code = l.withholding_code
            LIMIT 1), '') || '(' || l.withholding_code || ')' END AS withholding,
        ${inLira("l.base_amount")} AS base, ${inLira("l.vat_amount")} AS vat,
        ${inLira("l.withholding_amount")} AS withheld
      FROM commercialdocument_document doc
      JOIN commercialdocument_line l ON l.document_id = doc.id AND l.deleted_at IS NULL
      WHERE doc.type IN (${quoted(TRADED)}) AND ${STANDING}
      UNION ALL
      SELECT m.id, m.date, ${MONTH("m.date")}, substr(m.date, 1, 7), 'Gider fişi', m.document_ref,
        m.party_name, m.search, m.vat_rate, '',
        CAST(ROUND((-m.amount - ${SPENT_SIGN} * m.vat_amount) * m.rate / 1000000.0) AS INTEGER),
        CAST(ROUND(${SPENT_SIGN} * m.vat_amount * m.rate / 1000000.0) AS INTEGER), 0
      FROM ${MONEY_FROM}
      WHERE ${MONEY_KIND} = 'expense' AND m.vat_amount > 0 AND ${MONEY_COUNTS}) t`,
  rowKey: "id",
  columns: [
    DAY,
    MONTH_COLUMN,
    TYPE_COLUMN,
    NUMBER_COLUMN,
    PARTY,
    { key: "vat_rate", label: "KDV oranı", kind: "pct" },
    { key: "withholding", label: "Tevkifat", kind: "text", width: 14 },
    // Sales and purchases never add up to one sum: only the rows of a group do.
    ...(
      [
        ["base", "Matrah"],
        ["vat", "KDV"],
        ["withheld", "Tevkif edilen"],
        ["net_vat", "Kalan KDV"],
      ] as const
    ).map(([key, label]): ReportColumn => ({
      key,
      label,
      kind: "money",
      aggregate: "sum",
      sort: true,
      width: 16,
    })),
  ],
  fields: ["month_sort", "search"],
  // VAT is declared month by month.
  filters: [{ ...PERIOD, default: "month" }, SEARCH],
  groupings: [
    {
      key: "month",
      label: "Aya, belge türüne ve orana göre",
      columns: ["month", "type_name", "vat_rate", "withholding"],
    },
    {
      key: "rate",
      label: "Belge türüne ve orana göre",
      columns: ["type_name", "vat_rate", "withholding"],
    },
  ],
  defaultGrouping: "month",
  sort: { key: "day", direction: "desc" },
};

/** R10: the dispatches still to be invoiced, with the last day for it. */
const unbilledReport = (today: () => string): ReportDefinition => ({
  id: "billing.unbilled",
  group: "billing",
  title: "Faturalanmamış irsaliyeler",
  description:
    "Faturası kesilmemiş ya da gelmemiş irsaliyeler ve fatura için son gün.",
  keywords: "irsaliye sevk teslim yedi gün",
  source: () => ({
    sql: `SELECT doc.id, doc.date AS day, ${TYPE_NAME} AS type_name, ${NUMBER} AS number,
        doc.party_name, doc.search, doc.currency, doc.payable_amount AS amount,
        date(doc.date, '+${String(INVOICE_WITHIN)} days') AS last_day,
        MAX(CAST(julianday(?) - julianday(doc.date) AS INTEGER) - ${String(INVOICE_WITHIN)}, 0)
          AS late_days
      FROM commercialdocument_document doc
      WHERE doc.type IN (${quoted(DISPATCH_TYPES)}) AND ${STANDING} AND NOT ${DISPATCH_INVOICED}`,
    params: [today()],
  }),
  rowKey: "id",
  columns: [
    DAY,
    TYPE_COLUMN,
    NUMBER_COLUMN,
    PARTY,
    CURRENCY,
    money("amount", "Tutar"),
    { key: "last_day", label: "Fatura için son gün", kind: "date", sort: true },
    { key: "late_days", label: "Geciken gün", kind: "integer", sort: true },
  ],
  fields: ["search"],
  filters: [SEARCH, CURRENCY_FILTER],
  sort: { key: "last_day", direction: "asc" },
});

const billingReports = (today: () => string): readonly ReportDefinition[] => [
  TRADE,
  VAT,
  unbilledReport(today),
];

/**
 * R01: a day a row, in lira: what was sold and bought (VAT in), what came and went, and what the
 * tills held at the day's end.
 */
const DAILY_REPORT: ReportDefinition = {
  id: "dashboard.daily",
  group: "dashboard",
  title: "Günlük özet",
  description:
    "Gün gün satış, alış, tahsilat, ödeme, gider ve kasada kalan para.",
  keywords: "gün sonu özet kasa tahsilat ciro",
  source: `WITH paper AS (
      SELECT doc.date AS day,
        SUM(CASE WHEN ${IS_SALE} THEN ${SIGN} * ${inLira("doc.payable_amount")} ELSE 0 END) AS sold,
        SUM(CASE WHEN ${IS_SALE} THEN 0 ELSE ${SIGN} * ${inLira("doc.payable_amount")} END) AS bought
      FROM commercialdocument_document doc
      WHERE doc.type IN (${quoted(TRADED)}) AND ${STANDING} GROUP BY doc.date),
    cash AS (
      SELECT m.date AS day,
        SUM(CASE WHEN ${MONEY_KIND} = 'collection' THEN m.amount_base ELSE 0 END) AS collected,
        SUM(CASE WHEN ${MONEY_KIND} = 'payment' THEN -m.amount_base ELSE 0 END) AS paid,
        SUM(CASE WHEN ${MONEY_KIND} = 'expense' THEN -m.amount_base ELSE 0 END) AS spent,
        SUM(CASE WHEN a.kind = 'cash' AND a.currency = 'TRY' THEN m.amount ELSE 0 END) AS moved
      FROM ${MONEY_FROM} JOIN treasury_account a ON a.id = m.account_id
      WHERE m.deleted_at IS NULL GROUP BY m.date),
    days AS (SELECT day FROM paper UNION SELECT day FROM cash)
    SELECT days.day, COALESCE(paper.sold, 0) AS sold, COALESCE(paper.bought, 0) AS bought,
      COALESCE(cash.collected, 0) AS collected, COALESCE(cash.paid, 0) AS paid,
      COALESCE(cash.spent, 0) AS spent,
      SUM(COALESCE(cash.moved, 0)) OVER (ORDER BY days.day) AS till
    FROM days LEFT JOIN paper ON paper.day = days.day LEFT JOIN cash ON cash.day = days.day`,
  rowKey: "day",
  columns: [
    DAY,
    lira("sold", "Satış"),
    lira("bought", "Alış"),
    lira("collected", "Tahsilat"),
    lira("paid", "Ödeme"),
    lira("spent", "Gider"),
    { key: "till", label: "Gün sonunda kasa", kind: "money", width: 18 },
  ],
  filters: [{ ...PERIOD, default: "month" }],
  sort: { key: "day", direction: "desc" },
};

export { billingReports, DAILY_REPORT };
