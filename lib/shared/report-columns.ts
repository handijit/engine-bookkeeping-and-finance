import type { ReportColumn, ReportDefinition } from "@handijitcom/report";

import { CURRENCY_OPTIONS } from "./currency";

/** The column a report shows a currency in. */
const CURRENCY_LABEL = "currency_label";

/** A stored value said in words, inside SQL. */
const caseOf = (
  column: string,
  labels: readonly (readonly [string, string])[]
): string =>
  `CASE ${column} ${labels
    .map(([value, label]) => `WHEN '${value}' THEN '${label}'`)
    .join(" ")} ELSE '' END`;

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
  options: CURRENCY_OPTIONS,
} as const;
/**
 * A report whose "Para birimi" column says the currency as people read it ("TL"): the code stays
 * beside it for the amounts, which are formatted and added up by it.
 */
const withCurrencyLabel = (report: ReportDefinition): ReportDefinition => {
  if (!report.columns.some(({ key }) => key === "currency")) return report;
  const { groupings, source } = report;
  const relabel = (key: string): string =>
    key === "currency" ? CURRENCY_LABEL : key;
  const labelled = (sql: string): string =>
    `SELECT held.*, ${caseOf(
      "held.currency",
      CURRENCY_OPTIONS.map(({ label, value }) => [value, label])
    )} AS ${CURRENCY_LABEL} FROM (${sql}) held`;
  return {
    ...report,
    source:
      typeof source === "string"
        ? labelled(source)
        : (values) => {
            const { sql, ...rest } = source(values);
            return { ...rest, sql: labelled(sql) };
          },
    columns: report.columns.map((column) => ({
      ...column,
      key: relabel(column.key),
    })),
    fields: [...(report.fields ?? []), "currency"],
    ...(groupings === undefined
      ? {}
      : {
          groupings: groupings.map((grouping) => ({
            ...grouping,
            columns: grouping.columns.map(relabel),
          })),
        }),
  };
};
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

export {
  AS_OF_FILTER,
  caseOf,
  CURRENCY,
  CURRENCY_FILTER,
  money,
  NAME,
  PHONE,
  phoneSql,
  SEARCH_FILTER,
  withCurrencyLabel,
};
