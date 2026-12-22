import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";

type Db = BookkeepingWorld["data"]["db"];

/** The id of the copy numbered `n.value`, in SQL. */
const COPY_ID = "printf('01900000-0000-7000-8000-%012d', n.value)";

/** Writes a row again `count` times, with `own` SQL in some of its columns: a large book at once. */
const addCopies = (
  db: Db,
  row: { readonly table: string; readonly key: string; readonly id: string },
  count: number,
  own: Readonly<Record<string, string>>
): void => {
  const names = (
    db.prepare(`SELECT name FROM pragma_table_info('${row.table}')`).all() as {
      name: string;
    }[]
  ).map(({ name }) => name);
  db.exec(`WITH RECURSIVE n (value) AS
      (SELECT 1 UNION ALL SELECT value + 1 FROM n WHERE value < ${String(count)})
    INSERT INTO ${row.table} (${names.join(", ")})
      SELECT ${names.map((name) => own[name] ?? `t.${name}`).join(", ")}
      FROM n JOIN ${row.table} t ON t.${row.key} = '${row.id}'`);
};

/** The oldest open debt written by hand, 20,001 times over: late, and no document's. */
const addOldDebts = (db: Db): void => {
  const [debt] = db
    .prepare(
      `SELECT movement_id AS id FROM party_open_item
        WHERE side = 'debit' ORDER BY due_date LIMIT 1`
    )
    .all() as { id: string }[];
  const { id = "" } = debt ?? {};
  const due_date = "'2026-01-05'";
  addCopies(db, { table: "party_movement", key: "id", id }, 20_001, {
    id: COPY_ID,
    source_type: "NULL",
    source_id: "NULL",
    due_date,
  });
  addCopies(db, { table: "party_open_item", key: "movement_id", id }, 20_001, {
    movement_id: COPY_ID,
    due_date,
  });
};

/** A document written 5,001 times over, found by the same words: a search too wide for the index. */
const addDocumentCopies = (db: Db, id: string): void =>
  addCopies(db, { table: "commercialdocument_document", key: "id", id }, 5001, {
    id: COPY_ID,
    number: "printf('KOPYA-%d', n.value)",
    movement_id: "NULL",
    external_ref: "NULL",
    edocument_number: "NULL",
  });

export { addDocumentCopies, addOldDebts };
