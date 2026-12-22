import type { ReportDefinition } from "@handijitcom/report";

import { CURRENCY, CURRENCY_FILTER, money } from "./report-columns";

/** R15: the statement lines no money movement of the program answers for yet, bank by bank. */
const UNMATCHED: ReportDefinition = {
  id: "reconciliation.unmatched",
  group: "treasury",
  title: "Eşleşmeyen ekstre satırları",
  description: "Banka ekstresinde olup programda karşılığı olmayan hareketler.",
  keywords: "banka ekstre eşleştirme mutabakat bekleyen",
  source: `SELECT l.id, a.name AS account_name, l.date, l.description, l.search,
      l.counterparty_name AS counterparty, l.currency,
      CASE WHEN l.amount > 0 THEN l.amount END AS money_in,
      CASE WHEN l.amount < 0 THEN -l.amount END AS money_out
    FROM matching_statement_line l JOIN treasury_account a ON a.id = l.account_id
    WHERE l.deleted_at IS NULL AND l.ignored = 0 AND l.amount <> COALESCE((
      SELECT SUM(m.amount) FROM treasury_movement m WHERE m.statement_line_id = l.id
        AND m.deleted_at IS NULL AND m.reversed_by IS NULL AND m.reversal_of IS NULL), 0)`,
  rowKey: "id",
  columns: [
    { key: "date", label: "Tarih", kind: "date", sort: true, width: 12 },
    { key: "account_name", label: "Banka", kind: "text", width: 20 },
    { key: "description", label: "Açıklama", kind: "text", width: 40 },
    { key: "counterparty", label: "Karşı taraf", kind: "text", width: 24 },
    CURRENCY,
    money("money_in", "Giren"),
    money("money_out", "Çıkan"),
  ],
  fields: ["search"],
  filters: [
    { key: "period", label: "Tarih", type: "dateRange", column: "date" },
    CURRENCY_FILTER,
    {
      key: "search",
      label: "Açıklama ya da karşı taraf",
      type: "search",
      column: "search",
    },
  ],
  groupings: [
    {
      key: "account",
      label: "Bankaya göre",
      columns: ["account_name", "currency"],
    },
  ],
  sort: { key: "date", direction: "desc" },
};

export { UNMATCHED };
