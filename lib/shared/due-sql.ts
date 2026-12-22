import { BILLING_SCHEDULE_RECORD_TYPES } from "@handijitcom/domain-billing-schedule";
import { SETTLING_KINDS } from "@handijitcom/domain-party";

import { SUPPLIER_TYPES } from "./records/billing";
import { CHEQUE_TARGET, WAITING_CHEQUES } from "./records/cheques";

const quoted = (values: readonly string[]): string =>
  values.map((value) => `'${value}'`).join(", ");

const RUN = BILLING_SCHEDULE_RECORD_TYPES.recurringRun;

/** The day a record was postponed to, by its type and id in SQL; null when it was not. */
const postponedTo = (key: string): string =>
  `(SELECT p.effective_date FROM billingschedule_due_override p
    WHERE p.source_key = ${key} AND p.deleted_at IS NULL)`;

/**
 * The day a cari movement (`m`, its agreed day `d`) is expected on: the day agreed for the debt,
 * else the day it was postponed to, else its own.
 */
const DUE_DAY = `COALESCE(d.due_on, ${postponedTo(
  "COALESCE(m.source_type || ':' || m.source_id, 'party.movement:' || m.id)"
)}, m.due_date)`;

/** A planned payment (`run`) nobody has paid: money written for it and taken back is no payment. */
const RUN_UNPAID = `COALESCE((SELECT SUM(t.amount) FROM treasury_movement t
    WHERE t.source_type = '${RUN}' AND t.source_id = run.id AND t.deleted_at IS NULL
      AND t.reversed_by IS NULL AND t.reversal_of IS NULL), 0) = 0`;

/**
 * Everything the company is still to be paid or to pay, read from the open debts themselves, so
 * that nothing kept beside them can fall behind: the open invoices and hand-written debts, the
 * planned payments nobody has paid, and the cheques and notes that wait for their day (they have
 * closed the debt they were given for). Money not matched yet, a return and a discount written
 * for a customer fall due on no day and are left out.
 */
const DUE_SQL = `SELECT o.movement_id AS id, m.version, m.created_at, m.updated_at,
    COALESCE(m.source_type, 'party.movement') AS source_type, COALESCE(m.source_id, m.id) AS source_id,
    CASE m.side WHEN 'debit' THEN 'receivable' ELSE 'payable' END AS direction,
    CASE WHEN doc.id IS NOT NULL THEN 'invoice' WHEN m.kind = 'opening' THEN 'opening'
      ELSE 'movement' END AS kind,
    o.account_id AS account, c.name, c.name_sort,
    c.search || ' ' || COALESCE(doc.search, '') AS search,
    COALESCE(CASE WHEN doc.type IN (${quoted(SUPPLIER_TYPES)}) THEN doc.external_ref END,
      doc.number, m.reference) AS reference,
    m.description, m.date, m.due_date AS original_date, ${DUE_DAY} AS due_date,
    m.amount, o.open_amount, o.currency,
    CAST(ROUND(o.open_amount * m.rate / 1000000.0) AS INTEGER) AS open_base
  FROM party_open_item o
  JOIN party_movement m ON m.id = o.movement_id
  JOIN party_account a ON a.id = o.account_id AND a.deleted_at IS NULL
  JOIN party_contact c ON c.id = a.contact_id AND c.deleted_at IS NULL
  LEFT JOIN party_item_due d ON d.movement_id = m.id AND d.deleted_at IS NULL
  LEFT JOIN commercialdocument_document doc ON m.source_type = 'commercialdocument.document'
    AND doc.id = m.source_id
  WHERE m.reversal_of IS NULL AND m.reversed_by IS NULL
    AND m.kind NOT IN (${quoted([...SETTLING_KINDS, "cheque", "note", "return"])})
    AND NOT (m.kind = 'adjustment' AND m.side = 'credit' AND c.kind = 'customer')
  UNION ALL
  SELECT run.id, run.version, run.created_at, run.updated_at, '${RUN}', run.id, 'payable', 'planned',
    NULL, task.name, task.name_sort, task.search, '', COALESCE(task.note, ''), run.date, run.date,
    COALESCE(${postponedTo(`'${RUN}:' || run.id`)}, run.date), run.amount, run.amount,
    task.currency, run.amount
  FROM billingschedule_recurring_run run
  JOIN billingschedule_recurring_task task ON task.id = run.task_id AND task.kind = 'payment'
  WHERE run.deleted_at IS NULL AND ${RUN_UNPAID}
  UNION ALL
  SELECT q.id, q.version, q.created_at, q.updated_at, '${CHEQUE_TARGET}', q.id,
    CASE q.direction WHEN 'received' THEN 'receivable' ELSE 'payable' END, q.kind,
    q.party_account_id, COALESCE(q.party_name, q.drawer_name, ''),
    COALESCE(qc.name_sort, q.party_name, q.drawer_name, ''), q.search, q.serial_no,
    COALESCE(q.note, ''), COALESCE(q.issue_date, q.due_date), q.due_date, q.due_date, q.amount,
    q.amount, q.currency, q.amount_base
  FROM treasury_cheque q
  LEFT JOIN party_account qa ON qa.id = q.party_account_id
  LEFT JOIN party_contact qc ON qc.id = qa.contact_id
  WHERE q.deleted_at IS NULL
    AND q.status IN (${quoted([...WAITING_CHEQUES.received, ...WAITING_CHEQUES.issued])})`;

export { DUE_DAY, DUE_SQL };
