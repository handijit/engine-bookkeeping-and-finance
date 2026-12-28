import { COMMERCIAL_DOCUMENT_TEXTS } from "@handijitcom/domain-commercial-document";
import type { ReportColumn, ReportDefinition } from "@handijitcom/report";

import {
  DISPATCH_INVOICED,
  DOCUMENT_VOID,
  documentsAddedUp,
  documentsOfDays,
} from "./document-sql";
import { quoted } from "./due-sql";
import { MONEY_COUNTS, MONEY_FROM, MONEY_KIND } from "./money-sql";
import {
  DISPATCH_TYPES,
  DOCUMENT_TYPES,
  INVOICE_WITHIN,
  SUPPLIER_TYPES,
} from "./records/billing";
import {
  caseOf,
  CURRENCY,
  CURRENCY_FILTER,
  money,
  wordsOf,
  searchBy,
} from "./report-columns";

const TYPE_NAME = caseOf("doc.type", wordsOf(DOCUMENT_TYPES));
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
const TRADED = quoted([...SOLD, "sales_return", ...BOUGHT, "purchase_return"]);
const LINES =
  "JOIN commercialdocument_line l ON l.document_id = doc.id AND l.deleted_at IS NULL";
const IS_SALE = `doc.type IN (${quoted([...SOLD, "sales_return"])})`;
const SIGN = `CASE WHEN doc.type IN ('sales_return', 'purchase_return') THEN -1 ELSE 1 END`;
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
const SEARCH = searchBy("Cari ya da belge no");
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
  source: documentsOfDays(
    ({
      day,
      id,
      name,
      turn,
    }) => `${id("l.id")} AS id, ${day} AS day, ${MONTH(day)} AS month,
      substr(${day}, 1, 7) AS month_sort, ${TYPE_NAME}${name} AS type_name, ${NUMBER} AS number,
      doc.party_name, doc.search, l.description AS item_name, ${UNIT_NAME} AS unit_name,
      ${turn}${SIGN} * l.quantity AS quantity,
      CASE WHEN ${IS_SALE} THEN 'sale' ELSE 'purchase' END AS way,
      CASE WHEN ${IS_SALE} THEN ${turn}${SIGN} * ${inLira("l.base_amount")} ELSE 0 END AS sold,
      CASE WHEN ${IS_SALE} THEN 0 ELSE ${turn}${SIGN} * ${inLira("l.base_amount")} END AS bought`,
    TRADED,
    LINES
  ),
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
const OWED_SIGN = `(CASE WHEN doc.type IN (${quoted([...SOLD, "purchase_return"])}) THEN 1 ELSE -1 END)`;
const SPENT_VAT = `CAST(ROUND(${SPENT_SIGN} * m.vat_amount * m.rate / 1000000.0) AS INTEGER)`;

/**
 * R09: VAT by rate and withholding. A return and a cancellation of a later day stand on their own
 * rows and an expense written with its VAT counts, so the accountant reads the declaration's lines
 * from it.
 * What is owed to the state is told by its side in the last column alone, which adds up: sales and
 * the return of a purchase add to it, purchases, expenses and the return of a sale take from it.
 * `0 +`: a column is of one kind in all three halves, for the order `documentsOfDays` tells of.
 */
const VAT: ReportDefinition = {
  id: "billing.vat",
  group: "billing",
  title: "KDV özeti",
  description:
    "Ay ay KDV: oran ve tevkifata göre matrah, KDV, tevkif edilen tutar ve ödenecek KDV.",
  keywords: "beyanname matrah tevkifat hesaplanan indirilecek vergi",
  source: `${documentsOfDays(
    ({
      day,
      id,
      name,
      turn,
    }) => `${id("l.id")} AS id, ${day} AS day, ${MONTH(day)} AS month,
        substr(${day}, 1, 7) AS month_sort, ${TYPE_NAME}${name} AS type_name, ${NUMBER} AS number,
        doc.party_name, doc.search, l.vat_rate,
        CASE WHEN l.withholding_code IS NULL THEN '' ELSE COALESCE((
            SELECT x.numerator || '/' || x.denominator || ' ' FROM commercialdocument_tax x
            WHERE x.document_id = doc.id AND x.tax_type = 'tevkifat' AND x.code = l.withholding_code
            LIMIT 1), '') || '(' || l.withholding_code || ')' END AS withholding,
        0 ${turn || "+"} ${inLira("l.base_amount")} AS base, 0 ${turn || "+"} ${inLira("l.vat_amount")} AS vat,
        0 ${turn || "+"} ${inLira("l.withholding_amount")} AS withheld,
        0 ${turn || "+"} (${inLira("l.vat_amount")} - ${inLira("l.withholding_amount")}) AS net_vat,
        0 ${turn || "+"} ${OWED_SIGN} * (${inLira("l.vat_amount")} - ${inLira("l.withholding_amount")}) AS owed_vat`,
    TRADED,
    LINES
  )}
      UNION ALL
      SELECT m.id, m.date, ${MONTH("m.date")}, substr(m.date, 1, 7), 'Gider fişi', m.document_ref || '',
        m.party_name, m.search, m.vat_rate, '',
        0 + CAST(ROUND((-m.amount - ${SPENT_SIGN} * m.vat_amount) * m.rate / 1000000.0) AS INTEGER),
        0 + ${SPENT_VAT}, 0, 0 + ${SPENT_VAT}, 0 - ${SPENT_VAT}
      FROM ${MONEY_FROM}
      WHERE ${MONEY_KIND} = 'expense' AND m.vat_amount > 0 AND ${MONEY_COUNTS}`,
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
    lira("owed_vat", "Ödenecek KDV"),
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
      WHERE doc.type IN (${quoted(DISPATCH_TYPES)}) AND doc.deleted_at IS NULL
        AND doc.finalized_at IS NOT NULL AND NOT ${DOCUMENT_VOID} AND NOT ${DISPATCH_INVOICED}`,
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

/** Past so long a period most of the documents are of it. */
const SEASON_MS = 100 * 86_400_000;
/** What a period filter gives the source; an open end is null. */
type DaySpan = { readonly from: string | null; readonly to: string | null };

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
  // Only the period's days are added up; what the tills held before it is one sum of theirs.
  source: ({ period }) => {
    const { from = null, to = null } = (period ?? {}) as Partial<DaySpan>;
    const span = [from ?? "", to ?? "9999-12-31"];
    const isLong =
      from === null ||
      to === null ||
      Date.parse(to) - Date.parse(from) > SEASON_MS;
    return {
      sql: `WITH paper AS (
      SELECT day, SUM(sold) AS sold, SUM(bought) AS bought FROM (${documentsAddedUp(
        ({ day, turn }) => `${day} AS day,
        CASE WHEN ${IS_SALE} THEN ${turn}${SIGN} * ${inLira("doc.payable_amount")} ELSE 0 END AS sold,
        CASE WHEN ${IS_SALE} THEN 0 ELSE ${turn}${SIGN} * ${inLira("doc.payable_amount")} END AS bought`,
        TRADED,
        isLong
      )}) GROUP BY day HAVING SUM(stands) > 0),
    cash AS (
      SELECT m.date AS day,
        SUM(CASE WHEN ${MONEY_KIND} = 'collection' THEN m.amount_base ELSE 0 END) AS collected,
        SUM(CASE WHEN ${MONEY_KIND} = 'payment' THEN -m.amount_base ELSE 0 END) AS paid,
        SUM(CASE WHEN ${MONEY_KIND} = 'expense' THEN -m.amount_base ELSE 0 END) AS spent,
        SUM(CASE WHEN a.kind = 'cash' AND a.currency = 'TRY' THEN m.amount ELSE 0 END) AS moved
      FROM ${MONEY_FROM} JOIN treasury_account a ON a.id = m.account_id
      WHERE m.deleted_at IS NULL AND m.date BETWEEN ? AND ? GROUP BY m.date),
    held AS (
      SELECT COALESCE(SUM(m.amount), 0) AS amount FROM treasury_account a
      CROSS JOIN treasury_movement m ON m.account_id = a.id
      WHERE a.kind = 'cash' AND a.currency = 'TRY' AND m.deleted_at IS NULL AND m.date < ?),
    days AS (SELECT day FROM paper UNION SELECT day FROM cash)
    SELECT days.day, COALESCE(paper.sold, 0) AS sold, COALESCE(paper.bought, 0) AS bought,
      COALESCE(cash.collected, 0) AS collected, COALESCE(cash.paid, 0) AS paid,
      COALESCE(cash.spent, 0) AS spent,
      held.amount + SUM(COALESCE(cash.moved, 0)) OVER (ORDER BY days.day) AS till
    FROM days CROSS JOIN held LEFT JOIN paper ON paper.day = days.day LEFT JOIN cash ON cash.day = days.day`,
      params: [...span, ...span, ...span, ...span, ...span.slice(0, 1)],
    };
  },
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
