/** Whether a document (`doc`) is cancelled, or refused by the other side. */
const DOCUMENT_VOID = `EXISTS (SELECT 1 FROM commercialdocument_event e
  WHERE e.document_id = doc.id AND e.kind IN ('cancelled', 'rejected'))`;

/** Whether nothing of a dispatch (`doc`) is left to invoice, its undelivered goods taken out. */
const DISPATCH_INVOICED = `NOT EXISTS (SELECT 1 FROM commercialdocument_line l
  LEFT JOIN commercialdocument_line_progress p ON p.line_id = l.id
  WHERE l.document_id = doc.id AND l.deleted_at IS NULL
    AND l.quantity > COALESCE(p.invoiced_quantity, 0) + COALESCE((SELECT SUM(u.quantity)
      FROM commercialdocument_event u WHERE u.line_id = l.id), 0))`;

export { DISPATCH_INVOICED, DOCUMENT_VOID };
