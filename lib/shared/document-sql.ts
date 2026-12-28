const VOIDING = "('cancelled', 'rejected')";
/** Whether a document (`doc`) is cancelled, or refused by the other side. */
const DOCUMENT_VOID = `EXISTS (SELECT 1 FROM commercialdocument_event e
  WHERE e.document_id = doc.id AND e.kind IN ${VOIDING})`;

/** One of the days a document counts on: the day itself, what turns its amounts, its row's words. */
type PaperDay = {
  readonly day: string;
  readonly turn: "" | "-";
  /** The row's id, out of the one its column holds. */
  readonly id: (column: string) => string;
  /** Follows the name of the document's type. */
  readonly name: string;
};

/**
 * The issued documents (`doc`) of a period, one rule for every report, as the money's
 * (`MONEY_COUNTS`): a document stands on its own day whatever became of it later, and one cancelled
 * on a later day comes off on that day. Only what is cancelled on its own day falls.
 *
 * SQLite puts the two halves in the order asked for as it reads them, so that a page needs its own
 * rows alone, while their columns are of one kind (an id put together says it is text) and it knows
 * that nearly every document is of the types asked for: by day is the short way then, not by type.
 */
const documentsOfDays = (
  columns: (paper: PaperDay) => string,
  types: string,
  join = ""
): string => {
  const isOfType = `doc.type IN (${types})`;
  const issued = `doc.deleted_at IS NULL AND doc.finalized_at IS NOT NULL`;
  return `SELECT ${columns({ day: "doc.date", turn: "", id: (column) => column, name: "" })}
      FROM commercialdocument_document doc ${join}
      WHERE likelihood(${isOfType}, 0.95) AND ${issued} AND NOT EXISTS (SELECT 1 FROM commercialdocument_event e
        WHERE e.document_id = doc.id AND e.kind IN ${VOIDING} AND e.date <= doc.date)
    UNION ALL
    SELECT ${columns({ day: "back.date", turn: "-", id: (column) => `CAST(${column} || ':back' AS TEXT)`, name: " || ' iptali'" })}
      FROM commercialdocument_event back
      CROSS JOIN commercialdocument_document doc ON doc.id = back.document_id ${join}
      WHERE back.kind IN ${VOIDING} AND back.date > doc.date AND ${isOfType} AND ${issued}`;
};

/**
 * The same documents to be added up by the day: every issued one, less those that fall (`stands`:
 * -1), of which there are few, in place of a question for each. A day stands while its `stands`
 * add up to more than nothing. `isLong`: past a season the table is read through, not day by day.
 */
const documentsAddedUp = (
  columns: (paper: Omit<PaperDay, "id" | "name">) => string,
  types: string,
  isLong: boolean
): string => {
  const isIssued = `doc.type IN (${types}) AND doc.deleted_at IS NULL AND doc.finalized_at IS NOT NULL`;
  const own = columns({ day: "doc.date", turn: "" });
  return `SELECT ${own}, 1 AS stands
      FROM commercialdocument_document doc ${isLong ? "NOT INDEXED" : ""}
      WHERE ${isIssued} AND doc.date BETWEEN ? AND ?
    UNION ALL
    SELECT ${columns({ day: "doc.date", turn: "-" })}, -1
      FROM (SELECT DISTINCT document_id FROM commercialdocument_event WHERE kind IN ${VOIDING}) void
      CROSS JOIN commercialdocument_document doc ON doc.id = void.document_id
      WHERE ${isIssued} AND doc.date BETWEEN ? AND ? AND EXISTS (SELECT 1 FROM commercialdocument_event e
        WHERE e.document_id = doc.id AND e.kind IN ${VOIDING} AND e.date <= doc.date)
    UNION ALL
    SELECT ${columns({ day: "back.date", turn: "-" })}, 1
      FROM commercialdocument_event back
      CROSS JOIN commercialdocument_document doc ON doc.id = back.document_id
      WHERE back.kind IN ${VOIDING} AND back.date > doc.date AND ${isIssued} AND back.date BETWEEN ? AND ?`;
};

/** Whether nothing of a dispatch (`doc`) is left to invoice, its undelivered goods taken out. */
const DISPATCH_INVOICED = `NOT EXISTS (SELECT 1 FROM commercialdocument_line l
  LEFT JOIN commercialdocument_line_progress p ON p.line_id = l.id
  WHERE l.document_id = doc.id AND l.deleted_at IS NULL
    AND l.quantity > COALESCE(p.invoiced_quantity, 0) + COALESCE((SELECT SUM(u.quantity)
      FROM commercialdocument_event u WHERE u.line_id = l.id), 0))`;

/** Whether everything on an invoice (`doc`) was given back: what is closed by that is not paid. */
const DOCUMENT_RETURNED = `(EXISTS (SELECT 1 FROM commercialdocument_line_progress p
    JOIN commercialdocument_line l ON l.id = p.line_id AND l.deleted_at IS NULL
    WHERE l.document_id = doc.id AND p.returned_quantity > 0)
  AND NOT EXISTS (SELECT 1 FROM commercialdocument_line l
    LEFT JOIN commercialdocument_line_progress p ON p.line_id = l.id
    WHERE l.document_id = doc.id AND l.deleted_at IS NULL
      AND l.quantity > COALESCE(p.returned_quantity, 0)))`;

export {
  DISPATCH_INVOICED,
  DOCUMENT_RETURNED,
  DOCUMENT_VOID,
  documentsAddedUp,
  documentsOfDays,
};
