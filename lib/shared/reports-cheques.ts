import type { ReportDefinition } from "@handijitcom/report";

import {
  CHEQUE_DIRECTIONS,
  CHEQUE_KINDS,
  CHEQUE_STATES,
  DISHONOURED,
  drawerSql,
  WAITING_CHEQUES,
} from "./records/cheques";
import { caseOf, CURRENCY, CURRENCY_FILTER, money } from "./report-columns";

const wordsOf = (
  options: readonly { readonly value: string; readonly label: string }[]
): readonly (readonly [string, string])[] =>
  options.map(({ label, value }) => [value, label]);
const choices = (
  options: readonly { readonly value: string; readonly label: string }[]
) => options.map(({ label, value }) => ({ value, label }));

const CHEQUE_SQL = `c.id, c.serial_no AS number, c.search, c.kind, c.direction, c.status,
  ${caseOf("c.kind", wordsOf(CHEQUE_KINDS))} AS kind_name,
  ${caseOf("c.direction", wordsOf(CHEQUE_DIRECTIONS))} AS direction_name,
  ${caseOf("c.status", wordsOf(CHEQUE_STATES))} AS status_name,
  c.party_name, ${drawerSql("c")} AS drawer, c.bank_name AS bank, c.due_date,
  CASE c.direction WHEN 'received' THEN c.amount END AS to_collect,
  CASE c.direction WHEN 'issued' THEN c.amount END AS to_pay, c.currency`;

/** What comes in and what goes out never add up to one total. */
const AMOUNTS = [
  money("to_collect", "Tahsil edilecek"),
  money("to_pay", "Ödenecek"),
];

const NUMBER = {
  key: "number",
  label: "Evrak no",
  kind: "code",
  width: 16,
} as const;
const PARTY = {
  key: "party_name",
  label: "Cari",
  kind: "text",
  width: 28,
} as const;
const DRAWER = {
  key: "drawer",
  label: "Keşideci ya da borçlu",
  kind: "text",
  width: 24,
} as const;
const BANK = { key: "bank", label: "Banka", kind: "text", width: 18 } as const;
const DUE = {
  key: "due_date",
  label: "Vade",
  kind: "date",
  sort: true,
  width: 12,
} as const;
const STATUS = {
  key: "status_name",
  label: "Durum",
  kind: "text",
  width: 16,
} as const;
const SEARCH = {
  key: "search",
  label: "Evrak no, cari ya da banka",
  type: "search",
  column: "search",
} as const;

/** R11: the cheques and notes that wait for their day, on both sides, by the month they fall in. */
const PORTFOLIO: ReportDefinition = {
  id: "cheques.portfolio",
  group: "cheques",
  title: "Çek ve senet portföyü",
  description: "Eldeki ve verilen evrak; hangi ay ne kadar vadesi geliyor.",
  keywords: "çek senet portföy vade dağılım verilen alınan",
  source: `SELECT ${CHEQUE_SQL}, substr(c.due_date, 6, 2) || '.' || substr(c.due_date, 1, 4) AS month,
      substr(c.due_date, 1, 7) AS month_sort
    FROM treasury_cheque c WHERE c.deleted_at IS NULL AND c.status IN (${[
      ...WAITING_CHEQUES.received,
      ...WAITING_CHEQUES.issued,
    ]
      .map((status) => `'${status}'`)
      .join(", ")})`,
  rowKey: "id",
  columns: [
    DUE,
    {
      key: "month",
      label: "Vade ayı",
      kind: "text",
      sort: "month_sort",
      width: 10,
    },
    { key: "direction_name", label: "Yön", kind: "text", width: 10 },
    { key: "kind_name", label: "Tür", kind: "text", width: 10 },
    NUMBER,
    PARTY,
    DRAWER,
    BANK,
    STATUS,
    CURRENCY,
    ...AMOUNTS,
  ],
  fields: ["month_sort", "search", "kind", "direction"],
  filters: [
    { key: "period", label: "Vade", type: "dateRange", column: "due_date" },
    {
      key: "direction",
      label: "Yön",
      type: "choice",
      column: "direction",
      options: choices(CHEQUE_DIRECTIONS),
    },
    {
      key: "kind",
      label: "Tür",
      type: "choice",
      column: "kind",
      options: choices(CHEQUE_KINDS),
    },
    CURRENCY_FILTER,
    SEARCH,
  ],
  groupings: [
    {
      key: "month",
      label: "Vade ayına göre",
      columns: ["month", "direction_name", "currency"],
    },
    {
      key: "party",
      label: "Cariye göre",
      columns: ["party_name", "direction_name", "currency"],
    },
    {
      key: "status",
      label: "Duruma göre",
      columns: ["status_name", "direction_name", "currency"],
    },
  ],
  sort: { key: "due_date", direction: "asc" },
};

/** R12: the cheques and notes that were not paid on their day, with what the bank wrote on them. */
const DISHONOURS: ReportDefinition = {
  id: "cheques.dishonoured",
  group: "cheques",
  title: "Karşılıksız evrak",
  description: "Karşılıksız çıkan ve ödenmeyen evrak; banka şerhi ve takip.",
  keywords: "karşılıksız protesto takip şerh avukat",
  source: `SELECT ${CHEQUE_SQL}, e.date AS dishonoured_on, e.bank_note, e.bank_liability
    FROM treasury_cheque c JOIN treasury_cheque_event e ON e.id = (
      SELECT last.id FROM treasury_cheque_event last
      WHERE last.cheque_id = c.id AND last.to_status = 'bounced' AND last.reverses IS NULL
        AND NOT EXISTS (SELECT 1 FROM treasury_cheque_event back WHERE back.reverses = last.id)
      ORDER BY last.created_at DESC, last.id DESC LIMIT 1)
    WHERE c.deleted_at IS NULL AND c.status IN (${DISHONOURED.map((status) => `'${status}'`).join(", ")})`,
  rowKey: "id",
  columns: [
    {
      key: "dishonoured_on",
      label: "Karşılıksız çıktığı gün",
      kind: "date",
      sort: true,
      width: 14,
    },
    { key: "kind_name", label: "Tür", kind: "text", width: 10 },
    NUMBER,
    PARTY,
    DRAWER,
    BANK,
    DUE,
    STATUS,
    { key: "bank_note", label: "Banka şerhi", kind: "text", width: 28 },
    CURRENCY,
    money("bank_liability", "Bankanın ödeyeceği"),
    ...AMOUNTS,
  ],
  fields: ["search", "direction"],
  filters: [
    {
      key: "period",
      label: "Karşılıksız çıktığı gün",
      type: "dateRange",
      column: "dishonoured_on",
    },
    {
      key: "direction",
      label: "Yön",
      type: "choice",
      column: "direction",
      options: choices(CHEQUE_DIRECTIONS),
    },
    CURRENCY_FILTER,
    SEARCH,
  ],
  groupings: [
    { key: "party", label: "Cariye göre", columns: ["party_name", "currency"] },
  ],
  sort: { key: "dishonoured_on", direction: "desc" },
};

const CHEQUE_REPORTS: readonly ReportDefinition[] = Object.freeze([
  PORTFOLIO,
  DISHONOURS,
]);

export { CHEQUE_REPORTS };
