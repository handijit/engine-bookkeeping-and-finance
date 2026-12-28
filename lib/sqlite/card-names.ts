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

/** What a task or an attachment of a cari points at. */
const ACCOUNT_TARGET = "party.account";
/** The task a payment promise whose day has come opens. */
const PROMISE_TASK = "party.promise";
/** The words of that task, which name the cari. */
const promiseTitle = (name: string): string => `Ödeme sözü: ${name}`;

/** What a record of its own says of the cari's card, which may be something else than the card. */
type Written = {
  readonly table: TableDefinition;
  /** Each column that says it, by the card's column it is of. */
  readonly says: Readonly<Record<string, string>>;
  /** The column that says whose account the record is of. */
  readonly account: string;
  /** Which of the records still change: what is over keeps the words of its day. */
  readonly living: string;
  readonly words?: (value: string) => string;
};

/** The buyer of a document, as `partyOf` takes it from the card. */
const BUYER: Written["says"] = {
  name: "party_name",
  tax_number: "party_tax_number",
  tax_office: "party_tax_office",
  address: "party_address",
  district: "party_district",
  city: "party_city",
  country: "party_country",
  postal_code: "party_postal_code",
  email: "party_email",
  phone_e164: "party_phone",
};

const WRITTEN: readonly Written[] = [
  {
    table: COMMERCIAL_DOCUMENT_TABLES.document,
    says: BUYER,
    account: "account_id",
    living: "finalized_at IS NULL",
  },
  {
    table: TREASURY_TABLES.cheque,
    says: { name: "drawer_name" },
    account: "party_account_id",
    living: `NOT ${endedChequeSql("treasury_cheque")}`,
  },
  {
    table: REMINDER_TABLES.task,
    says: { name: "title" },
    account: "target_id",
    living: `kind = '${PROMISE_TASK}' AND target_type = '${ACCOUNT_TARGET}' AND status = 'open'`,
    words: promiseTitle,
  },
];

/** The tables a merge of two cards writes here: `contacts.unmerge` gives their search back too. */
const FOLLOWING_TABLES = WRITTEN.map(({ table }) => table);

type Reads = Pick<SqlConnection, "prepare">;
type Row = Readonly<Record<string, unknown>>;
type Named = Row & { readonly id: string; readonly version: number };

/** A card's value as a record keeps it: blank is none. */
const valueOf = (value: unknown): string | null => {
  const text = typeof value === "string" ? value.trim() : "";
  return text === "" ? null : text;
};

/** A card as it is stored, a removed one too. */
const cardOf = (db: Reads, contact: string): Row =>
  db
    .prepare("SELECT * FROM party_contact WHERE id = ?")
    .get(contact) as unknown as Row;

/**
 * What the living records of a card say that one of `former` said to the letter, and the card no
 * longer says: each with its new values. What says anything else was written so, and stays.
 */
const followed = function* (
  db: Reads,
  contact: string,
  card: Row,
  former: readonly Row[]
) {
  for (const { account, living, says, table, words = String } of WRITTEN) {
    const said = (of: Row, column: string): string | null => {
      const value = valueOf(of[column]);
      return value === null ? null : words(value);
    };
    const rows = db
      .prepare(
        // An account with papers is not removed; the live ones are found by their index.
        `SELECT * FROM ${table.name} WHERE ${account} IN
            (SELECT id FROM party_account WHERE contact_id = ? AND deleted_at IS NULL)
          AND deleted_at IS NULL AND ${living}`
      )
      .all(contact) as unknown as readonly Named[];
    for (const row of rows) {
      const next: Record<string, string | null> = {};
      for (const [of, column] of Object.entries(says)) {
        const [own, now] = [valueOf(row[column]), said(card, of)];
        if (
          own !== now &&
          // A column that is not there was never another: it proves nothing.
          former.some((one) => Object.hasOwn(one, of) && said(one, of) === own)
        )
          next[column] = now;
      }
      if (Object.keys(next).length > 0) yield { next, row, table };
    }
  }
};

/**
 * A card changed, or made one with `to`: its drafts, its promises' tasks and the drawer of its
 * cheques that said what it said say what the card says now.
 */
const followCard = (
  data: DataContext,
  contact: string,
  { from, to }: { readonly from: Row; readonly to: Row }
): void => {
  if (Object.keys(BUYER).every((column) => from[column] === to[column])) return;
  for (const { next, row, table } of followed(data.db, contact, to, [from]))
    createStore(data, table).update(row.id, row.version, next);
};

/** What each card said before, by what the journal proves, and what the cards made one with it did. */
const formerCards = (db: Reads): ReadonlyMap<string, readonly Row[]> => {
  const former = new Map<string, Row[]>();
  const add = (contact: string, ...cards: readonly Row[]): void => {
    former.set(contact, [...(former.get(contact) ?? []), ...cards]);
  };
  const changed = db
    .prepare(
      `SELECT row_id AS contact, changes FROM data_journal
        WHERE table_name = 'party_contact' AND op = 'update' ORDER BY seq`
    )
    .all() as { contact: string; changes: string }[];
  for (const { changes, contact } of changed) {
    const before = Object.entries(
      JSON.parse(changes) as Record<string, unknown>
    ).flatMap(([column, pair]) =>
      Object.hasOwn(BUYER, column) && Array.isArray(pair)
        ? [[column, pair[0] as unknown] as const]
        : []
    );
    add(contact, Object.fromEntries(before));
  }
  // In the order they were made one: a card brings what was made one with it before.
  const merged = db
    .prepare(
      `SELECT old_id AS gone, new_id AS kept FROM data_merge_map
        WHERE table_name = 'party_contact' AND deleted_at IS NULL ORDER BY created_at, id`
    )
    .all() as { gone: string; kept: string }[];
  for (const { gone, kept } of merged)
    add(kept, cardOf(db, gone), ...(former.get(gone) ?? []));
  return former;
};

/**
 * The same for the cards changed or made one before the records followed them. A record that says
 * what no card of its cari ever said is left as it is.
 */
const followFormerCards = (db: Reads): void => {
  for (const [contact, cards] of formerCards(db))
    for (const { next, row, table } of followed(
      db,
      contact,
      cardOf(db, contact),
      cards
    )) {
      const after: Row = { ...row, ...next };
      const columns = Object.keys(next);
      db.prepare(
        `UPDATE ${table.name} SET ${columns.map((column) => `${column} = ?`).join(", ")}, search = ?
          WHERE id = ?`
      ).run(
        ...(Object.values(next) as (string | null)[]),
        searchText(...table.search.map((each) => after[each] as string)),
        row.id
      );
    }
};

/** What a card's new words move in a draft's row. */
const MOVED_BY_CARD = new Set([
  ...Object.values(BUYER),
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
    ([column, value]) => MOVED_BY_CARD.has(column) || value === previous[column]
  );

export {
  ACCOUNT_TARGET,
  cardOf,
  followCard,
  followFormerCards,
  FOLLOWING_TABLES,
  isDraftNaming,
  PROMISE_TASK,
  promiseTitle,
};
