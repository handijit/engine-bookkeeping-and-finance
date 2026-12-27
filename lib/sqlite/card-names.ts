import { searchText } from "@handijitcom/data";
import type { TableDefinition } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type {
  DataContext,
  SqlConnection,
  WriteEvent,
} from "@handijitcom/data/sqlite";
import { COMMERCIAL_DOCUMENT_TABLES } from "@handijitcom/domain-commercial-document/sqlite";
import { REMINDER_TABLES } from "@handijitcom/domain-reminder/sqlite";
import { TREASURY_TABLES } from "@handijitcom/domain-treasury/sqlite";
import { endedChequeSql } from "@handijitcom/engine-bookkeeping-and-finance";

/** The task a payment promise whose day has come opens. */
const PROMISE_TASK = "party.promise";
/** The words of that task, which name the cari. */
const promiseTitle = (name: string): string => `Ödeme sözü: ${name}`;

/** A name written on a record of its own, which may say something else than the cari's card. */
type Written = {
  readonly table: TableDefinition;
  readonly column: string;
  /** The column that says whose account the record is of. */
  readonly account: string;
  /** Which of the records still change: what is over keeps the name of its day. */
  readonly living: string;
  readonly words?: (name: string) => string;
};

const WRITTEN: readonly Written[] = [
  {
    table: COMMERCIAL_DOCUMENT_TABLES.document,
    column: "party_name",
    account: "account_id",
    living: "finalized_at IS NULL",
  },
  {
    table: TREASURY_TABLES.cheque,
    column: "drawer_name",
    account: "party_account_id",
    living: `NOT ${endedChequeSql("treasury_cheque")}`,
  },
  {
    table: REMINDER_TABLES.task,
    column: "title",
    account: "target_id",
    living: `kind = '${PROMISE_TASK}' AND status = 'open'`,
    words: promiseTitle,
  },
];

type Named = { readonly id: string; readonly version: number };

/** The living records of a card that say exactly `name`. */
const saying = (
  db: Pick<SqlConnection, "prepare">,
  { account, column, living, table, words = String }: Written,
  contact: string,
  name: string
): readonly Named[] =>
  db
    .prepare(
      `SELECT * FROM ${table.name} WHERE ${account} IN (SELECT id FROM party_account WHERE contact_id = ?)
        AND ${column} = ? AND deleted_at IS NULL AND ${living}`
    )
    .all(contact, words(name)) as unknown as readonly Named[];

/**
 * A card renamed: its drafts, its promises' tasks and the drawer of its cheques that said its old
 * name to the letter say the new one. One that says another name was written so, and stays.
 */
const followCardName = (
  data: DataContext,
  contact: string,
  { from, to }: { readonly from: string; readonly to: string }
): void => {
  if (from === to) return;
  for (const written of WRITTEN) {
    const { column, table, words = String } = written;
    const store = createStore(data, table);
    for (const { id, version } of saying(data.db, written, contact, from))
      store.update(id, version, { [column]: words(to) });
  }
};

/**
 * The same for the cards renamed before the records followed them: an old name is one the journal
 * says the card had. A record that says any other name is left as it is.
 */
const followFormerNames = (db: Pick<SqlConnection, "prepare">): void => {
  const renamed = db
    .prepare(
      `SELECT DISTINCT c.id AS contact, c.name AS name, json_extract(j.changes, '$.name[0]') AS former
        FROM data_journal j JOIN party_contact c ON c.id = j.row_id
        WHERE j.table_name = 'party_contact' AND j.op = 'update'
          AND json_extract(j.changes, '$.name[0]') <> c.name`
    )
    .all() as { contact: string; former: string; name: string }[];
  for (const { contact, former, name } of renamed)
    for (const written of WRITTEN) {
      const { column, table, words = String } = written;
      for (const row of saying(db, written, contact, former)) {
        const next: Record<string, unknown> = {
          ...row,
          [column]: words(name),
        };
        db.prepare(
          `UPDATE ${table.name} SET ${column} = ?, search = ? WHERE id = ?`
        ).run(
          words(name),
          searchText(...table.search.map((each) => next[each] as string)),
          row.id
        );
      }
    }
};

/** What a new name moves in a draft's row. */
const MOVED_BY_NAME = new Set([
  "party_name",
  "search",
  "updated_at",
  "version",
]);

/**
 * Whether a write changes only whom a draft names. A closed period holds what is issued, and the
 * days and amounts of the rest: a draft in it still follows its cari's card, so that it is not
 * issued by an old name once the period is open again.
 */
const isDraftNaming = ({ op, previous, row, table }: WriteEvent): boolean =>
  op === "update" &&
  table.name === COMMERCIAL_DOCUMENT_TABLES.document.name &&
  previous?.["finalized_at"] === null &&
  Object.entries(row).every(
    ([column, value]) => MOVED_BY_NAME.has(column) || value === previous[column]
  );

export {
  followCardName,
  followFormerNames,
  isDraftNaming,
  PROMISE_TASK,
  promiseTitle,
};
