const VOIDING = "('cancelled', 'rejected')";
/** Whether a document (`doc`) is cancelled, or refused by the other side. */
const DOCUMENT_VOID = `EXISTS (SELECT 1 FROM commercialdocument_event e
  WHERE e.document_id = doc.id AND e.kind IN ${VOIDING})`;

/** One of the days a document counts on: the day itself, what turns its amounts, its row's words. */
type PaperDay = {
  readonly day: string;
  readonly turn: "" | "-";
  /** Follows the row's id and the name of the document's type. */
  readonly id: string;
  readonly name: string;
};

/**
 * The issued documents (`doc`) of a period, one rule for every report, as the money's
 * (`MONEY_COUNTS`): a document stands on its own day whatever became of it later, and one cancelled
 * on a later day comes off on that day. Only what is cancelled on its own day falls.
 */
const documentsOfDays = (
  columns: (paper: PaperDay) => string,
  types: string,
  join = ""
): string => {
  const issued = `doc.type IN (${types}) AND doc.deleted_at IS NULL AND doc.finalized_at IS NOT NULL`;
  return `SELECT ${columns({ day: "doc.date", turn: "", id: "", name: "" })}
      FROM commercialdocument_document doc ${join}
      WHERE ${issued} AND NOT EXISTS (SELECT 1 FROM commercialdocument_event e
        WHERE e.document_id = doc.id AND e.kind IN ${VOIDING} AND e.date <= doc.date)
    UNION ALL
    SELECT ${columns({ day: "back.date", turn: "-", id: " || ':back'", name: " || ' iptali'" })}
      FROM commercialdocument_event back
      CROSS JOIN commercialdocument_document doc ON doc.id = back.document_id ${join}
      WHERE back.kind IN ${VOIDING} AND back.date > doc.date AND ${issued}`;
};

/** Whether nothing of a dispatch (`doc`) is left to invoice, its undelivered goods taken out. */
const DISPATCH_INVOICED = `NOT EXISTS (SELECT 1 FROM commercialdocument_line l
  LEFT JOIN commercialdocument_line_progress p ON p.line_id = l.id
  WHERE l.document_id = doc.id AND l.deleted_at IS NULL
    AND l.quantity > COALESCE(p.invoiced_quantity, 0) + COALESCE((SELECT SUM(u.quantity)
      FROM commercialdocument_event u WHERE u.line_id = l.id), 0))`;

export { DISPATCH_INVOICED, DOCUMENT_VOID, documentsOfDays };
