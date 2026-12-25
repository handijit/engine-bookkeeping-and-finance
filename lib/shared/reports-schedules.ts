import type { ReportDefinition } from "@handijitcom/report";

import { DUE_SQL } from "./due-sql";
import { DUE_DIRECTIONS, DUE_KINDS } from "./records/schedules";
import {
  caseOf,
  CURRENCY,
  CURRENCY_FILTER,
  money,
  NAME,
} from "./report-columns";

const wordsOf = (
  options: readonly { readonly value: string; readonly label: string }[]
): readonly (readonly [string, string])[] =>
  options.map(({ label, value }) => [value, label]);

/** R04: what falls due and what is late today, on both sides. */
const duesReport = (today: () => string): ReportDefinition => ({
  id: "schedules.dues",
  group: "schedules",
  title: "Vadesi gelen ve geçenler",
  description: "Hangi gün kimden ne alınacak, kime ne ödenecek; ne gecikti.",
  keywords: "vade ödeme tahsilat geciken yaklaşan takvim",
  source: () => ({
    sql: `SELECT due.*, ${caseOf("due.direction", wordsOf(DUE_DIRECTIONS))} AS direction_name,
        ${caseOf("due.kind", wordsOf(DUE_KINDS))} AS kind_name,
        MAX(CAST(julianday(day.today) - julianday(due.due_date) AS INTEGER), 0) AS days_late,
        due.due_date < day.today AS is_late
      FROM (${DUE_SQL}) due, (SELECT ? AS today) day`,
    params: [today()],
  }),
  rowKey: "id",
  columns: [
    { key: "due_date", label: "Vade", kind: "date", sort: true, width: 12 },
    { key: "direction_name", label: "Yön", kind: "text", width: 16 },
    { ...NAME, label: "Cari ya da ödeme" },
    { key: "kind_name", label: "Tür", kind: "text", width: 14 },
    { key: "reference", label: "Belge no", kind: "code", width: 18 },
    CURRENCY,
    money("amount", "Tutar"),
    money("open_amount", "Kalan"),
    { key: "days_late", label: "Geciken gün", kind: "integer", sort: true },
  ],
  fields: ["name_sort", "search", "direction", "is_late"],
  filters: [
    {
      key: "search",
      label: "Cari ya da ödeme ara",
      type: "search",
      column: "search",
    },
    { key: "period", label: "Vade", type: "dateRange", column: "due_date" },
    {
      key: "direction",
      label: "Yön",
      type: "choice",
      column: "direction",
      options: DUE_DIRECTIONS.map(({ label, value }) => ({ value, label })),
    },
    {
      key: "late",
      label: "Yalnız gecikenler",
      type: "boolean",
      column: "is_late",
    },
    CURRENCY_FILTER,
  ],
  groupings: [
    { key: "direction", label: "Yöne göre", columns: ["direction_name"] },
    { key: "name", label: "Cariye göre", columns: ["name"] },
  ],
  sort: { key: "due_date", direction: "asc" },
});

export { duesReport };
