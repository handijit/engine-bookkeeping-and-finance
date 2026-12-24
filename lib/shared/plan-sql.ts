import { DOCUMENT_VOID } from "./document-sql";

const DOCUMENT = "commercialdocument.document";

/**
 * The lines (`pa`) of the payment plans that wrote an invoice's debt in its place, each with its
 * own day: the document has no movement of its own then (`finalize`'s `postsDebt: false`).
 */
const PLAN_LINES = `billingschedule_accrual pa WHERE pa.source_type = '${DOCUMENT}'
  AND pa.plan_id IS NOT NULL AND pa.kind = 'installment' AND pa.reversed_by IS NULL
  AND pa.deleted_at IS NULL`;

/** The cari movements a plan wrote for a document. */
const planMovements = (document: string): string =>
  `SELECT pa.party_movement_id FROM ${PLAN_LINES} AND pa.source_id = ${document}`;

/**
 * Whether the debt of a final document (`doc`) may stand in a plan's lines. A cancelled invoice
 * owes nothing, though its sale and the plan stand until it is issued again.
 */
const IS_PLANNED = `doc.movement_id IS NULL AND doc.finalized_at IS NOT NULL AND NOT ${DOCUMENT_VOID}`;

/** What is open of a document (`doc`), its own debt's open item being `o`. */
const DOCUMENT_OPEN = `CASE WHEN ${IS_PLANNED} THEN (SELECT SUM(po.open_amount)
    FROM party_open_item po WHERE po.movement_id IN (${planMovements("doc.id")}))
  ELSE o.open_amount END`;

/** The first open day of a document's plan; null for a document with a debt of its own. */
const PLAN_DAY = `CASE WHEN ${IS_PLANNED} THEN (SELECT MIN(COALESCE(pd.due_on, pm.due_date))
    FROM party_open_item po JOIN party_movement pm ON pm.id = po.movement_id
    LEFT JOIN party_item_due pd ON pd.movement_id = pm.id AND pd.deleted_at IS NULL
    WHERE po.movement_id IN (${planMovements("doc.id")})) END`;

export { DOCUMENT_OPEN, IS_PLANNED, PLAN_DAY, PLAN_LINES, planMovements };
