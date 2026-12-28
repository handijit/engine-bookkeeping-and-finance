import { BILLING_SCHEDULE_RECORD_TYPES } from "@handijitcom/domain-billing-schedule";
import { COMMERCIAL_DOCUMENT_RECORD_TYPES } from "@handijitcom/domain-commercial-document";
import { UNDUE_KINDS } from "@handijitcom/domain-party";

import { SUPPLIER_TYPES } from "./records/billing";
import { CHEQUE_TARGET, WAITING_CHEQUES } from "./records/cheques";

const quoted = (values: readonly string[]): string =>
  values.map((value) => `'${value}'`).join(", ");

const RUN = BILLING_SCHEDULE_RECORD_TYPES.recurringRun;
const ACCRUAL = BILLING_SCHEDULE_RECORD_TYPES.accrual;
const DOCUMENT = COMMERCIAL_DOCUMENT_RECORD_TYPES.document;

/** The day a record was postponed to, by its type and id in SQL; null when it was not. */
const postponedTo = (key: string): string =>
  `(SELECT p.effective_date FROM billingschedule_due_override p
    WHERE p.source_key = ${key} AND p.deleted_at IS NULL)`;

/**
 * The day a cari movement (`m`, its agreed day `d`) is expected on: the day agreed for the debt,
 * else the day it was postponed to, else its own.
 */
const DUE_DAY = `COALESCE(d.due_on, ${postponedTo(
  `CASE WHEN m.part_id IS NULL
    THEN COALESCE(m.source_type || ':' || m.source_id, 'party.movement:' || m.id)
    ELSE 'party.movement:' || m.id END`
)}, m.due_date)`;

/** A planned payment (`run`) nobody has paid: money written for it and taken back is no payment. */
const RUN_UNPAID = `COALESCE((SELECT SUM(t.amount) FROM treasury_movement t
    WHERE t.source_type = '${RUN}' AND t.source_id = run.id AND t.deleted_at IS NULL
      AND t.reversed_by IS NULL AND t.reversal_of IS NULL), 0) = 0`;

/**
 * The days open debts were postponed to, by movement: a few rows, read once for every debt. A debt
 * is known by its source; one a merge of two caris brought beside another of its source
 * (`part_id`) by its movement, as domain-billing-schedule knows it.
 */
const POSTPONED = `(SELECT m.id AS movement_id, p.effective_date
    FROM billingschedule_due_override p
    JOIN party_movement m ON m.source_type = p.source_type AND m.source_id = p.source_id
      AND m.part_id IS NULL
    WHERE p.deleted_at IS NULL
  UNION ALL
  SELECT p.source_id, p.effective_date FROM billingschedule_due_override p
    WHERE p.deleted_at IS NULL AND p.source_type = 'party.movement')`;

/** The open items (`o`) as they are kept, with what `OPEN_DAY` reads. */
const OPEN_FROM = `party_open_item o
  LEFT JOIN party_item_due d ON d.movement_id = o.movement_id AND d.deleted_at IS NULL
  LEFT JOIN ${POSTPONED} late ON late.movement_id = o.movement_id`;
const OPEN_DAY = "COALESCE(d.due_on, late.effective_date, o.due_date)";
/**
 * An open item (`o`) that falls due on a day. Money not matched yet, a return and a discount
 * written for a customer fall due on none.
 */
const FALLS_DUE = `o.kind NOT IN (${quoted(UNDUE_KINDS)})
    AND NOT (o.kind = 'adjustment' AND o.side = 'credit' AND EXISTS (SELECT 1 FROM party_account w
      JOIN party_contact wc ON wc.id = w.contact_id
      WHERE w.id = o.account_id AND wc.kind = 'customer'))`;
const WAITING = `q.deleted_at IS NULL
    AND q.status IN (${quoted([...WAITING_CHEQUES.received, ...WAITING_CHEQUES.issued])})`;
const RUN_DAY = `COALESCE(${postponedTo(`'${RUN}:' || run.id`)}, run.date)`;
const RUN_FROM = `billingschedule_recurring_run run
  JOIN billingschedule_recurring_task task ON task.id = run.task_id AND task.kind = 'payment'
  WHERE run.deleted_at IS NULL AND ${RUN_UNPAID}`;

/** An open debt (`o`) as a line of `DUE_LINE_SQL`, falling due on `day`. */
const debtLine = (day: string): string => `SELECT o.movement_id AS id,
    CASE o.side WHEN 'debit' THEN 'receivable' ELSE 'payable' END AS direction,
    o.account_id AS account, NULL AS own, NULL AS own_name, ${day} AS due_date,
    o.open_amount, CASE o.currency WHEN 'TRY' THEN o.open_amount ELSE (SELECT
      CAST(ROUND(o.open_amount * m.rate / 1000000.0) AS INTEGER) FROM party_movement m
      WHERE m.id = o.movement_id) END AS open_base`;
/** The lines that are no debt of a cari's account: the planned payments and the cheques. */
const OTHER_LINES = `SELECT run.id, 'payable', NULL, task.search, task.name_sort, ${RUN_DAY}, run.amount,
    run.amount
  FROM ${RUN_FROM}
  UNION ALL
  SELECT q.id, CASE q.direction WHEN 'received' THEN 'receivable' ELSE 'payable' END,
    q.party_account_id, q.search, COALESCE(q.party_name, q.drawer_name, ''), q.due_date,
    q.amount, q.amount_base
  FROM treasury_cheque q
  WHERE ${WAITING}`;

/**
 * The lines of `DUE_SQL` by what a count, a total and an order read: which side, whose, when and
 * how much in lira. It reads the open debts alone, so that a large book answers at once; `own` is
 * the search text of a line that is no debt of a cari's account.
 */
const DUE_LINE_SQL = `${debtLine(OPEN_DAY)}
  FROM ${OPEN_FROM}
  WHERE ${FALLS_DUE}
  UNION ALL
  ${OTHER_LINES}`;

/** The debts whose day is no longer their own: one was agreed for them, or they were postponed. */
const MOVED_DEBT_SQL = `(SELECT movement_id FROM party_item_due WHERE deleted_at IS NULL
    UNION ALL SELECT movement_id FROM ${POSTPONED})`;
/**
 * The lines of `DUE_LINE_SQL` in two halves. The debts on their own day are nearly all of a large
 * book and are read by the day from party's index, no further than a page needs; the rest are few.
 */
const DUE_OWN_DAY_SQL = `${debtLine("o.due_date")}
  FROM party_open_item o
  WHERE o.movement_id NOT IN ${MOVED_DEBT_SQL} AND ${FALLS_DUE}`;
const DUE_REST_SQL = `${debtLine(OPEN_DAY)}
  FROM ${OPEN_FROM}
  WHERE o.movement_id IN ${MOVED_DEBT_SQL} AND ${FALLS_DUE}
  UNION ALL
  ${OTHER_LINES}`;

/**
 * Everything the company is still to be paid or to pay, read from the open debts themselves, so
 * that nothing kept beside them can fall behind: the open invoices, line by line when a plan
 * (`plan`) wrote their debt, the hand-written debts, the
 * planned payments nobody has paid, and the cheques and notes that wait for their day (they have
 * closed the debt they were given for).
 */
const DUE_SQL = `SELECT o.movement_id AS id, m.version, m.created_at, m.updated_at,
    CASE WHEN m.part_id IS NULL AND m.source_type IS NOT NULL THEN m.source_type
      ELSE 'party.movement' END AS source_type,
    CASE WHEN m.part_id IS NULL THEN COALESCE(m.source_id, m.id) ELSE m.id END AS source_id,
    CASE o.side WHEN 'debit' THEN 'receivable' ELSE 'payable' END AS direction,
    CASE WHEN doc.id IS NOT NULL THEN 'invoice' WHEN o.kind = 'opening' THEN 'opening'
      ELSE 'movement' END AS kind,
    o.account_id AS account, doc.id AS document, c.name, c.name_sort,
    c.search || ' ' || COALESCE(doc.search, '') AS search,
    COALESCE(CASE WHEN plan.id IS NOT NULL THEN m.description
      WHEN doc.type IN (${quoted(SUPPLIER_TYPES)}) THEN doc.external_ref END, doc.number, m.reference) AS reference,
    m.description, COALESCE(m.counts_from, m.date) AS date, m.due_date AS original_date, ${OPEN_DAY} AS due_date,
    m.amount, o.open_amount, o.currency,
    CAST(ROUND(o.open_amount * m.rate / 1000000.0) AS INTEGER) AS open_base
  FROM ${OPEN_FROM}
  JOIN party_movement m ON m.id = o.movement_id
  JOIN party_account a ON a.id = o.account_id
  JOIN party_contact c ON c.id = a.contact_id
  LEFT JOIN billingschedule_accrual plan ON m.source_type = '${ACCRUAL}' AND plan.id = m.source_id
    AND plan.plan_id IS NOT NULL AND plan.source_type = '${DOCUMENT}'
  LEFT JOIN commercialdocument_document doc
    ON doc.id = CASE m.source_type WHEN '${DOCUMENT}' THEN m.source_id ELSE plan.source_id END
  WHERE ${FALLS_DUE}
  UNION ALL
  SELECT run.id, run.version, run.created_at, run.updated_at, '${RUN}', run.id, 'payable', 'planned',
    NULL, NULL, task.name, task.name_sort, task.search, '', COALESCE(task.note, ''), run.date, run.date,
    ${RUN_DAY}, run.amount, run.amount,
    task.currency, run.amount
  FROM ${RUN_FROM}
  UNION ALL
  SELECT q.id, q.version, q.created_at, q.updated_at, '${CHEQUE_TARGET}', q.id,
    CASE q.direction WHEN 'received' THEN 'receivable' ELSE 'payable' END, q.kind,
    q.party_account_id, NULL, COALESCE(qc.name, q.party_name, q.drawer_name, ''),
    COALESCE(qc.name_sort, q.party_name, q.drawer_name, ''),
    q.search || ' ' || COALESCE(qc.search, ''), q.serial_no,
    COALESCE(q.note, ''), COALESCE(q.issue_date, q.due_date), q.due_date, q.due_date, q.amount,
    q.amount, q.currency, q.amount_base
  FROM treasury_cheque q
  LEFT JOIN party_account qa ON qa.id = q.party_account_id
  LEFT JOIN party_contact qc ON qc.id = qa.contact_id
  WHERE ${WAITING}`;

export {
  DUE_DAY,
  DUE_LINE_SQL,
  DUE_OWN_DAY_SQL,
  DUE_REST_SQL,
  DUE_SQL,
  FALLS_DUE,
  MOVED_DEBT_SQL,
  OPEN_DAY,
  OPEN_FROM,
  quoted,
};
