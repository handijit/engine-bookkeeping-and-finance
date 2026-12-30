import { BILLING_SCHEDULE_RECORD_TYPES } from "@handijitcom/domain-billing-schedule";
import type { Rate6 } from "@handijitcom/decimal";
import type { Kurus } from "@handijitcom/decimal";
import type {
  AccountId,
  ContactId,
  CustomerStatement,
  Movement,
  MovementId,
  StatementSource,
} from "@handijitcom/domain-party";
import {
  buildCustomerStatement,
  dueDaySql,
  movementKindLabel,
} from "@handijitcom/domain-party";
import {
  contactPersonRecordService,
  tagRecordService,
} from "@handijitcom/domain-party/sqlite";
import {
  ACCOUNT,
  ACCOUNT_KINDS,
  CONTACT_GROUP,
  LETTER,
  MOVEMENT,
  OUTPUT,
  PERSON,
  PROMISE,
  PROMISE_PAYING_KINDS,
  QUICK_TEXT,
  TAG,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  fieldOf,
  inClause,
  operation,
  operationTable,
  rangeClause,
  readPage,
  searchClause,
  textOf,
  withColumns,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { newId, uniqueKey } from "@handijitcom/data";
import { z } from "zod";

import { NOTHING_TO_OPEN, statementNames } from "../cancelled-names";
import { PROMISE_TASK, promiseTitle } from "../card-names";
import { createHandDebts } from "../hand-debt";
import type { HandDebt } from "../hand-debt";
import { ask, hit, IN, refuse } from "../kit";
import { lateDuesOf } from "./schedules";
import { askingOfTwins } from "../same-person";
import { ACCOUNT_TARGET } from "../world";
import type { BookkeepingWorld, StoredRow } from "../world";
import { accountColumns } from "../list-columns";

/** Whom the company owes: the accounts whose balance is on their side. */
const CREDITORS = {
  from: `party_balance b
    JOIN party_account a ON a.id = b.account_id AND a.deleted_at IS NULL
    JOIN party_contact c ON c.id = a.contact_id AND c.deleted_at IS NULL`,
  where: { sql: "b.credit > b.debit", params: [] },
};

/** What the lira rows of "Borçlu olduklarımız" add up to. */
const owedToOthers = (read: BookkeepingWorld["read"]): number => {
  // A sum is always one row.
  const { amount } = read.one<{ amount: number }>(
    `SELECT COALESCE(SUM(b.credit - b.debit), 0) AS amount FROM ${CREDITORS.from}
      WHERE ${CREDITORS.where.sql} AND a.currency = 'TRY'`
  ) as { amount: number };
  return amount;
};

/** The source of a line written by hand: its description names it in the statement. */
const ENTRY_SOURCE = "bookkeeping.entry";
/** What the reason for going over the limit is written after, in the line's description. */
const OVER_LIMIT = "Limit aşımı: ";
/** The line's own words: why it went over the limit is the company's, not the customer's to read. */
const withoutReason = (description: string): string => {
  const at = description.indexOf(OVER_LIMIT);
  return at < 0 ? description : description.slice(0, at).replace(/ · $/u, "");
};
const BASE_CURRENCY = "TRY";

/** What a person writes of a debt of a customer's ("Borç yaz"). */
const DEBT = {
  amount: IN.amount,
  date: IN.day.optional(),
  description: z.string().trim().max(300).default(""),
};

const PROMISE_LABEL = "Ödeme sözü";

const KIND_LABELS: ReadonlyMap<string, string> = new Map(
  ACCOUNT_KINDS.map(({ label, value }) => [value, label])
);

/** A line of an account written inside the caller's transaction (`party.movementWithin`). */
type EntryInput = {
  readonly account: string;
  readonly date: string;
  readonly side: "debit" | "credit";
  readonly amount: number;
  readonly description: string;
  readonly dueDate?: string | null;
  readonly rate?: number | null;
};

/** What the other modules and a sector call inside their own transaction. */
type PartyFaces = {
  readonly movementWithin: (entry: EntryInput) => Movement;
};

type LetterRow = StoredRow & {
  readonly account_id: string;
  readonly as_of: string;
  readonly balance: number;
  readonly currency: string;
  readonly response: string;
};

type QuickTextRow = StoredRow & { readonly scope: string };

/** The hand-made faces of the ledger the engine's modules share. */
const createPartyFaces = ({ party, settle }: BookkeepingWorld): PartyFaces => ({
  movementWithin: ({
    account,
    amount,
    date,
    description,
    dueDate = null,
    rate = null,
    side,
  }) => {
    const owner =
      party.accounts.get(account as AccountId) ??
      refuse("NOT_FOUND", "Cari bulunamadı.", { field: "account" });
    if (owner.currency !== BASE_CURRENCY && rate === null)
      refuse(
        "INVALID",
        `${owner.currency} carisinde kur gerekir: 1 ${owner.currency} kaç lira?`,
        { field: "rate" }
      );
    if (dueDate !== null && dueDate < date)
      refuse("INVALID", "Vade hareketin gününden önce olamaz.", {
        field: "due_date",
      });
    const movement = party.ledger.post({
      accountId: owner.id,
      date,
      ...(dueDate === null ? {} : { dueDate }),
      kind: side === "debit" ? "charge" : "adjustment",
      side,
      amount: amount as Kurus,
      ...(owner.currency === BASE_CURRENCY || rate === null
        ? {}
        : { rate: rate as Rate6, rateDate: date }),
      sourceType: ENTRY_SOURCE,
      sourceId: newId(),
      description,
    });
    settle(owner.id);
    return movement;
  },
});

/** An account's statement between two days, both included. */
type StatementReader = (
  account: string,
  range: { readonly from?: string; readonly to?: string }
) => CustomerStatement;

/** The statement every page and printout reads: a line written by hand goes by its own words. */
const createStatementReader = ({
  party,
  read,
  registry,
}: BookkeepingWorld): StatementReader => {
  /** A line named by what is written on it, else by its kind. */
  const byItsWords =
    (document: string): StatementSource =>
    (documentId, { id, kind }) => {
      const written = read.one<{ description: string; stands: number }>(
        // One that takes a line back is named by that line, not by why it was taken back.
        // What was corrected stands in a later line of its own record: that one is opened.
        `SELECT o.description, EXISTS (SELECT 1 FROM party_movement s
            WHERE s.source_type = m.source_type AND s.source_id = m.source_id
              AND s.reversed_by IS NULL AND s.reversal_of IS NULL) AS stands
          FROM party_movement m
          JOIN party_movement o ON o.id = COALESCE(m.reversal_of, m.id) WHERE m.id = ?`,
        id
      ) as { description: string; stands: number };
      const description = withoutReason(written.description);
      // What "Hızlı hareket" calls its two sides.
      const type = kind === "adjustment" ? "Alacak" : movementKindLabel(kind);
      return {
        // A line taken back has nothing left to open.
        document: written.stands === 1 ? document : NOTHING_TO_OPEN,
        documentId,
        number: "",
        label: description === "" ? type : description,
        type,
        description,
      };
    };
  for (const type of [ENTRY_SOURCE, BILLING_SCHEDULE_RECORD_TYPES.accrual])
    registry.statementSources.set(type, byItsWords(type));
  return (account, range) => {
    const statement = party.ledger.accountStatement({
      accountId: (
        party.accounts.get(account as AccountId) ??
        refuse("NOT_FOUND", "Cari bulunamadı.", { field: "account" })
      ).id,
      ...range,
    });
    return buildCustomerStatement(statement, {
      sources: statementNames(statement, registry.statementSources),
    });
  };
};

/** `party`: the cariler with their ledger, promises, letters and duplicates. */
const partyModule = (
  world: BookkeepingWorld,
  {
    movementWithin,
    statementOf,
  }: PartyFaces & { readonly statementOf: StatementReader }
): OperationTable => {
  const {
    agingLimits,
    clock,
    contacts,
    data,
    operations,
    outputs,
    party,
    read,
    record,
    registry,
    settle,
    tasks,
  } = world;
  const { ledger } = party;

  const accountOf = (id: string) =>
    party.accounts.get(id as AccountId) ??
    refuse("NOT_FOUND", "Cari bulunamadı.", { field: "account" });

  // --- Elle borç --------------------------------------------------------------------------
  // The debts "Hızlı hareket" wrote are of the same source, so they are corrected here too.
  const handDebts = createHandDebts({
    ledger,
    source: ENTRY_SOURCE,
    today: clock.today,
  });
  const ownerOf = (debt: string): string =>
    read.one<{ account: string }>(
      `SELECT account_id AS account FROM party_movement WHERE source_type = ? AND source_id = ?
        AND side = 'debit' ORDER BY created_at DESC, id DESC LIMIT 1`,
      ENTRY_SOURCE,
      debt
    )?.account ?? refuse("NOT_FOUND", "Borç bulunamadı.");
  const said = (debt: HandDebt | null): HandDebt | null =>
    debt === null
      ? null
      : { ...debt, description: withoutReason(debt.description) };
  const askOfLimit = (
    account: string,
    more: number,
    accepted: readonly string[]
  ): void => {
    if (more <= 0) return;
    const { exceeded } = world.riskOf(account, more);
    ask(
      accepted,
      "over_limit",
      exceeded
        ? "Bu borç carinin risk limitini aşar. Yine de yazılsın mı?"
        : null
    );
  };

  // --- Cari hareketi ----------------------------------------------------------------------
  const LIVE = "m.reversed_by IS NULL AND m.reversal_of IS NULL";
  const MOVEMENT_FROM = `party_movement m JOIN party_account a ON a.id = m.account_id
    JOIN party_contact c ON c.id = a.contact_id LEFT JOIN party_open_item o ON o.movement_id = m.id`;
  const MOVEMENT_SELECT = `m.id, m.version, m.created_at, m.updated_at, m.deleted_at,
    m.account_id AS account, m.date, m.side, m.amount, NULLIF(m.description, '') AS description,
    m.due_date, m.rate, c.name AS account_name, m.currency,
    CASE m.side WHEN 'debit' THEN m.amount END AS debit,
    CASE m.side WHEN 'credit' THEN m.amount END AS credit,
    COALESCE(o.open_amount, 0) AS open_amount, m.source_type`;
  /** With a `day` the line stood until then; without one it never was (an entry undone). */
  const reverseEntry = (id: string, day?: string): void => {
    const movement = ledger.get(id as MovementId);
    if (movement?.sourceType !== ENTRY_SOURCE)
      refuse(
        "WRONG_STATUS",
        "Bu satır başka bir kayıttan gelir; onu yazıldığı yerden düzeltin."
      );
    else {
      ledger.reverse(movement.id, {
        reason: "Hareket silindi",
        ...(day === undefined || day < movement.date ? {} : { date: day }),
      });
      settle(movement.accountId);
    }
  };
  const movements: RecordService = {
    list: ({ filters, limit, offset, search, sort }) =>
      readPage(data.db, {
        select: MOVEMENT_SELECT,
        from: MOVEMENT_FROM,
        where: allOf([
          { sql: LIVE, params: [] },
          searchClause("c.search", search),
          inClause("m.account_id", filters.account),
          inClause("m.side", filters.side),
          rangeClause("m.date", filters.date ?? {}),
        ]),
        orderBy:
          sort.direction === "desc" ? "m.date DESC, m.id DESC" : "m.date, m.id",
        offset,
        limit,
      }),
    get: (id) =>
      read.one(
        `SELECT ${MOVEMENT_SELECT} FROM ${MOVEMENT_FROM} WHERE m.id = ? AND ${LIVE}`,
        id
      ) ?? null,
    save: ({ id, values }, previous) => {
      if (id !== null)
        refuse(
          "WRONG_STATUS",
          "Yazılmış hareket değişmez; silip yeniden yazın."
        );
      const value = fieldOf(values, previous);
      return movementWithin({
        account: value("account") as string,
        date: value("date") as string,
        side: value("side") as "debit" | "credit",
        amount: value("amount") as number,
        description: textOf(value("description")).trim(),
        dueDate: (value("due_date") ?? null) as string | null,
        rate: (value("rate") ?? null) as number | null,
      }).id;
    },
    remove: ({ id }) => {
      reverseEntry(id, clock.today());
    },
    undoInsert: ({ id }) => {
      reverseEntry(id);
    },
  };

  // --- Ödeme sözü -------------------------------------------------------------------------
  type Promised = ReturnType<typeof party.notes.promises>[number];
  /** The card's account in the promise's currency, the oldest when it has several. */
  const accountOfNote = (contact: string, currency: string): string | null =>
    read.one<{ id: string }>(
      `SELECT id FROM party_account WHERE contact_id = ? AND deleted_at IS NULL
        ORDER BY currency = ? DESC, created_at, id LIMIT 1`,
      contact,
      currency
    )?.id ?? null;
  const promiseRow = (note: Promised) => ({
    id: note.id as string,
    version: note.version,
    created_at: note.createdAt,
    updated_at: note.updatedAt,
    deleted_at: null,
    account: accountOfNote(note.contactId, note.currency),
    promised_on: note.promiseDate,
    amount: note.promiseAmount,
    note: note.text === PROMISE_LABEL ? null : note.text,
    account_name: note.contactName,
    currency: note.currency,
    paid: note.paid,
    status: note.status,
  });
  const promisesOf = (query: Parameters<typeof party.notes.promises>[0]) =>
    party.notes.promises({
      asOf: clock.today(),
      kinds: PROMISE_PAYING_KINDS,
      ...query,
    });
  const promises: RecordService = {
    list: ({ filters, limit, offset, search, sort }) => {
      const wanted = uniqueKey(search);
      const accounts = (filters.account ?? []) as readonly string[];
      const statuses = (filters.status ?? []) as readonly string[];
      const { from, to } = (filters["promised-on"] ?? {}) as {
        from?: string | null;
        to?: string | null;
      };
      const rows = promisesOf({
        ...(accounts[0] === undefined
          ? {}
          : { contactId: accountOf(accounts[0]).contactId }),
        ...(from == null ? {} : { from }),
        ...(to == null ? {} : { to }),
      }).filter(
        ({ contactName, status }) =>
          uniqueKey(contactName).includes(wanted) &&
          (statuses.length === 0 || statuses.includes(status))
      );
      if (sort.direction === "desc") rows.reverse();
      return {
        rows: rows.slice(offset, offset + limit).map(promiseRow),
        total: rows.length,
      };
    },
    get: (id) => {
      const owner = read.one<{ contact: ContactId }>(
        "SELECT contact_id AS contact FROM party_note WHERE id = ? AND deleted_at IS NULL",
        id
      );
      const found =
        owner === undefined
          ? undefined
          : promisesOf({ contactId: owner.contact }).find(
              (note) => note.id === id
            );
      return found === undefined ? null : promiseRow(found);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const account = accountOf(value("account") as string);
      if (previous !== null && account.id !== previous["account"])
        refuse(
          "INVALID",
          "Sözün carisi değişmez; silip doğru caride yeniden yazın.",
          { field: "account" }
        );
      const promisedOn = value("promised_on") as string;
      // A promise whose day has gone is still corrected; only its new day has to be ahead.
      if (
        promisedOn !== previous?.["promised_on"] &&
        promisedOn < clock.today()
      )
        refuse("INVALID", "Söz tarihi geçmiş bir gün olamaz.", {
          field: "promised_on",
        });
      const written = {
        text: textOf(value("note")).trim() || PROMISE_LABEL,
        promiseDate: promisedOn,
        promiseAmount: (value("amount") ?? null) as Kurus | null,
      };
      return id === null
        ? party.notes.add({
            contactId: account.contactId,
            currency: account.currency,
            ...written,
          }).id
        : party.notes.update(id as never, version as number, written).id;
    },
    remove: ({ id, version }) => {
      party.notes.remove(id as never, version);
    },
  };

  /**
   * One open task per cari whose promised day came and was not kept; closed once it is. Of every
   * card, or of these alone.
   */
  const scanPromises = (
    cards?: readonly string[]
  ): {
    readonly opened: number;
    readonly closed: number;
  } => {
    const today = clock.today();
    const due = new Map<string, Promised>();
    const notes =
      cards === undefined
        ? promisesOf({ to: today })
        : cards.flatMap((card) =>
            promisesOf({ contactId: card as ContactId, to: today })
          );
    for (const note of notes) {
      const account = accountOfNote(note.contactId, note.currency);
      if (note.status !== "kept" && account !== null) due.set(account, note);
    }
    let closed = 0;
    for (const { target_id: account, id, version } of read.all<{
      id: string;
      version: number;
      target_id: string;
    }>(
      `SELECT id, version, target_id FROM reminder_task
        WHERE kind = ? AND target_type = ? AND status = 'open' AND deleted_at IS NULL
          AND ${cards === undefined ? "TRUE" : "target_id IN (SELECT id FROM party_account WHERE contact_id IN (SELECT value FROM json_each(?)))"}`,
      PROMISE_TASK,
      ACCOUNT_TARGET,
      ...(cards === undefined ? [] : [JSON.stringify(cards)])
    ))
      if (!due.has(account)) {
        tasks.completeTask(id as never, version, "Söz yerine geldi.");
        closed += 1;
      }
    let opened = 0;
    for (const [account, note] of due) {
      const day = note.promiseDate as string;
      const handled = read.one(
        `SELECT 1 FROM reminder_task WHERE kind = ? AND target_type = ? AND target_id = ? AND deleted_at IS NULL
          AND (status = 'open' OR due_date >= ?)`,
        PROMISE_TASK,
        ACCOUNT_TARGET,
        account,
        day
      );
      if (handled !== undefined) continue;
      tasks.addTask({
        title: promiseTitle(note.contactName),
        kind: PROMISE_TASK,
        target: { type: ACCOUNT_TARGET, id: account },
        dueDate: day,
      });
      opened += 1;
    }
    return { opened, closed };
  };
  registry.scans.push(scanPromises);

  // --- Mutabakat mektubu ------------------------------------------------------------------
  const letterStore = world.store<LetterRow>("reconciliation_letter");
  const LETTER_FROM = `bookkeeping_reconciliation_letter l JOIN party_account a ON a.id = l.account_id
    JOIN party_contact c ON c.id = a.contact_id`;
  const LETTER_SELECT = `l.id, l.version, l.created_at, l.updated_at, l.deleted_at,
    l.account_id AS account, l.as_of, c.name AS account_name, l.balance, l.currency, l.response,
    l.response_amount, l.response_on, NULLIF(l.response_note, '') AS response_note`;
  const letters: RecordService = {
    list: ({ filters, limit, offset, search, sort }) =>
      readPage(data.db, {
        select: LETTER_SELECT,
        from: LETTER_FROM,
        where: allOf([
          { sql: "l.deleted_at IS NULL", params: [] },
          searchClause("c.search", search),
          inClause("l.account_id", filters.account),
          inClause("l.response", filters.response),
        ]),
        orderBy:
          sort.direction === "desc"
            ? "l.as_of DESC, l.id DESC"
            : "l.as_of, l.id",
        offset,
        limit,
      }),
    get: (id) =>
      read.one(
        `SELECT ${LETTER_SELECT} FROM ${LETTER_FROM} WHERE l.id = ? AND l.deleted_at IS NULL`,
        id
      ) ?? null,
    save: ({ id, values }) => {
      if (id !== null)
        refuse(
          "WRONG_STATUS",
          "Yazılmış mektup değişmez; silip yenisini yazın."
        );
      const value = fieldOf(values, null);
      const account = accountOf(value("account") as string);
      const asOf = value("as_of") as string;
      if (asOf > clock.today())
        refuse("INVALID", "Mutabakat tarihi ileri bir gün olamaz.", {
          field: "as_of",
        });
      const { id: written } = letterStore.insert({
        account_id: account.id,
        as_of: asOf,
        balance: statementOf(account.id, { to: asOf }).closing,
        currency: account.currency,
      });
      // Kept as it reads now: a later change of the card does not change the letter given.
      outputs.render({ output: OUTPUT.letter, record: written });
      return written;
    },
    remove: ({ id, version }, previous) => {
      if (previous.response !== "pending")
        refuse("WRONG_STATUS", "Yanıtı yazılmış mektup silinemez.");
      letterStore.remove(id, version);
    },
  };

  // --- Hazır açıklama ---------------------------------------------------------------------
  const quickStore = world.store<QuickTextRow>("quick_text");
  const QUICK_SELECT = `id, version, created_at, updated_at, deleted_at, text,
    NULLIF(shortcut, '') AS shortcut, scope, side, default_amount, sort_order`;
  const quickTexts: RecordService = {
    list: ({ filters, limit, offset, search }) =>
      readPage(data.db, {
        select: QUICK_SELECT,
        from: "bookkeeping_quick_text",
        where: allOf([
          { sql: "deleted_at IS NULL", params: [] },
          searchClause("search", search),
          inClause("scope", filters.scope),
        ]),
        orderBy: "sort_order, created_at, id",
        offset,
        limit,
      }),
    get: (id) =>
      read.one(
        `SELECT ${QUICK_SELECT} FROM bookkeeping_quick_text WHERE id = ? AND deleted_at IS NULL`,
        id
      ) ?? null,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const amount = (value("default_amount") ?? null) as number | null;
      const scope = value("scope") as string;
      const shortcut = textOf(value("shortcut")).trim();
      const taken = quickStore
        .list({ where: "scope = ?", params: [scope] })
        .some(
          (row) =>
            row.id !== id &&
            shortcut !== "" &&
            uniqueKey(row.shortcut as string) === uniqueKey(shortcut)
        );
      if (taken)
        refuse("CONFLICT", "Bu kısayol başka bir açıklamada kullanılıyor.", {
          field: "shortcut",
        });
      const row = {
        scope,
        text: (value("text") as string).trim(),
        shortcut,
        side: value("side") ?? null,
        default_amount: amount,
        currency: amount === null ? null : BASE_CURRENCY,
        sort_order: value("sort_order"),
      };
      return id === null
        ? quickStore.insert(row).id
        : quickStore.update(id, version as number, row).id;
    },
    remove: ({ id, version }) => {
      quickStore.remove(id, version);
    },
  };

  // --- Cari grubu -------------------------------------------------------------------------
  const groupRows = () =>
    party.groups.list().map((group) => ({
      id: group.id as string,
      version: group.version,
      created_at: group.createdAt,
      updated_at: group.updatedAt,
      deleted_at: null,
      name: group.name,
    }));
  const groups: RecordService = {
    list: ({ limit, offset, search }) => {
      const wanted = uniqueKey(search);
      const rows = groupRows().filter(({ name }) =>
        uniqueKey(name).includes(wanted)
      );
      return { rows: rows.slice(offset, offset + limit), total: rows.length };
    },
    get: (id) => groupRows().find((row) => row.id === id) ?? null,
    save: ({ id, values, version }, previous) =>
      party.groups.save({
        id: id as never,
        ...(version === null ? {} : { version }),
        name: fieldOf(values, previous)("name") as string,
      }).id,
    remove: ({ id, version }) => {
      party.groups.remove(id as never, version);
    },
  };

  // --- Search -----------------------------------------------------------------------------
  registry.sources.push({
    module: "party",
    find: (search, limit) =>
      contacts
        .list({
          search,
          filters: {},
          sort: { field: "name", direction: "asc" },
          offset: 0,
          limit,
        })
        .rows.map((row) =>
          hit(
            "account",
            row.id,
            row.name as string,
            KIND_LABELS.get(row.kind as string) as string
          )
        ),
  });

  // --- Operations -------------------------------------------------------------------------
  const riskOf = (account: string, amount: number) =>
    world.riskOf(accountOf(account).id, amount);
  const side = z.enum(["debit", "credit"]);
  const accountInput = z.object({ account: IN.id });
  const contactOf = (account: string): ContactId =>
    accountOf(account).contactId;

  return {
    ...record(CONTACT_GROUP as never, groups),
    ...record(TAG as never, tagRecordService(party, { context: data })),
    ...askingOfTwins(
      record(ACCOUNT as never, withColumns(contacts, accountColumns(world))),
      "party.account:save",
      party
    ),
    ...record(
      PERSON as never,
      contactPersonRecordService(party, { context: data, contacts })
    ),
    ...record(MOVEMENT as never, movements),
    ...record(PROMISE as never, promises),
    ...record(LETTER as never, letters),
    ...record(QUICK_TEXT as never, quickTexts),
    ...operationTable(operations, "party", {
      "party.quickMovement": operation({
        input: z.object({
          account: IN.id,
          amount: IN.amount,
          side: side.default("debit"),
          description: IN.note,
          date: IN.day.optional(),
          due_date: IN.day.nullable().default(null),
          rate: z.number().int().positive().nullable().default(null),
          reason: IN.note,
        }),
        // The ledger takes a line back by reversing it (`party.movement:remove`), not by undo.
        write: true,
        run: ({
          account,
          amount,
          date = clock.today(),
          description,
          due_date: dueDate,
          rate,
          reason,
          side: way,
        }) => {
          const risk = riskOf(account, way === "debit" ? amount : 0);
          const isOver = way === "debit" && risk.exceeded;
          if (isOver && reason === "")
            refuse(
              "INVALID",
              "Bu hareket risk limitini aşar; neden yazıldığını belirtin.",
              {
                field: "reason",
                details: { limit: risk.limit, risk: risk.risk },
              }
            );
          const { id } = movementWithin({
            account,
            date,
            side: way,
            amount,
            description: isOver
              ? [description, `${OVER_LIMIT}${reason}`]
                  .filter((part) => part !== "")
                  .join(" · ")
              : description,
            dueDate,
            rate,
          });
          // With its version: the notice's "Geri al" reverses the line by both.
          return read.one<{ id: string; version: number }>(
            "SELECT id, version FROM party_movement WHERE id = ?",
            id
          );
        },
      }),
      "party.charge": operation({
        input: z.object({ account: IN.id, ...DEBT, accept: IN.accept }),
        write: true,
        run: ({ accept: accepted, account, ...input }) => {
          const { currency, id } = accountOf(account);
          if (currency !== BASE_CURRENCY)
            refuse(
              "INVALID",
              "Dövizli cariye borç Hızlı hareket'ten yazılır; orada kur sorulur."
            );
          askOfLimit(account, input.amount, accepted);
          const written = handDebts.write(id, input);
          settle(id);
          return written;
        },
      }),
      "party.charge.change": operation({
        input: z.object({ debt: IN.id, ...DEBT, accept: IN.accept }),
        write: true,
        run: ({ accept: accepted, debt, ...input }) => {
          const old = handDebts.get(debt);
          const kept = old?.description ?? "";
          const owner = ownerOf(debt);
          askOfLimit(owner, input.amount - (old?.amount ?? 0), accepted);
          const changed = handDebts.change(
            owner,
            debt,
            {
              ...input,
              // Why the limit was passed stays with the line: the window does not show it.
              description: `${input.description}${kept.slice(withoutReason(kept).length)}`,
            },
            accepted
          );
          settle(owner);
          return said(changed);
        },
      }),
      // What it was comes back with it: "Geri al" writes it again with `party.charge.change`.
      "party.charge.reverse": operation({
        input: z.object({ debt: IN.id, accept: IN.accept }),
        write: true,
        run: ({ accept: accepted, debt }) => {
          const owner = ownerOf(debt);
          const before = handDebts.reverse(debt, accepted);
          settle(owner);
          return said(before);
        },
      }),
      "party.charge.get": operation({
        input: z.object({ debt: IN.id }),
        run: ({ debt }) => said(handDebts.get(debt)),
      }),
      "party.account.state": operation({
        input: accountInput,
        run: ({ account }) => {
          const { contactId, creditLimit, currency, id } = accountOf(account);
          const today = clock.today();
          // Sums are always one row.
          const owed = read.one<{ due: string | null; late: number }>(
            `SELECT MIN(day) AS due,
                COALESCE(SUM(CASE WHEN day < ? THEN open_amount END), 0) AS late
              FROM (SELECT ${dueDaySql("terms", "o")} AS day, o.open_amount FROM party_open_item o
                LEFT JOIN party_item_due d ON d.movement_id = o.movement_id AND d.deleted_at IS NULL
                WHERE o.account_id = ? AND o.side = 'debit')`,
            today,
            id
          ) as { due: string | null; late: number };
          const aging = (side: "debit" | "credit") => {
            const [row] = ledger.aging({
              accountIds: [id],
              limits: agingLimits(),
              side,
            });
            return row === undefined
              ? null
              : { notDue: row.notDue, buckets: row.buckets, total: row.total };
          };
          const risk = riskOf(account, 0);
          return {
            account: id,
            contact: contactId,
            today,
            limits: agingLimits(),
            limit: creditLimit,
            exceeded: risk.exceeded,
            // What the limit is compared with: the balance and the papers nobody has paid yet.
            risk: risk.risk,
            currency,
            balance: risk.balance,
            hasLateDebt: lateDuesOf(read, id, today).length > 0,
            dueDate: owed.due,
            overdueAmount: owed.late,
            receivable: aging("debit"),
            payable: aging("credit"),
          };
        },
      }),
      "party.account.statement": operation({
        input: accountInput.extend({
          from: IN.day.optional(),
          to: IN.day.optional(),
        }),
        run: ({ account, from, to }) =>
          statementOf(account, {
            ...(from === undefined ? {} : { from }),
            ...(to === undefined ? {} : { to }),
          }),
      }),
      "party.account.debtors": operation({
        input: z.object({
          search: z.string().max(200).default(""),
          overdueOnly: z.boolean().default(false),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(200).default(50),
        }),
        run: (query) =>
          ledger.debtors({ ...query, today: clock.today(), dueBy: "terms" }),
      }),
      // The other side of "Borçlular", with the columns of the accounts' own list.
      "party.account.creditors": operation({
        input: z.object({
          search: z.string().max(200).default(""),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(200).default(50),
        }),
        run: ({ limit, offset, search }) => {
          const { rows, total } = readPage<{ id: string }>(data.db, {
            select: "a.id",
            from: CREDITORS.from,
            where: allOf([CREDITORS.where, searchClause("c.search", search)]),
            orderBy: "b.credit - b.debit DESC, a.id",
            offset,
            limit,
          });
          return { rows: rows.map(({ id }) => contacts.get(id)), total };
        },
      }),
      "party.account.notes": operation({
        input: accountInput,
        run: ({ account }) =>
          party.notes
            .list(contactOf(account))
            .filter(({ promiseDate }) => promiseDate === null),
      }),
      "party.note.add": operation({
        input: accountInput.extend({
          text: z.string().trim().min(1, "Notu yazın.").max(2_000),
        }),
        undo: "Yeni not",
        run: ({ account, text }) =>
          party.notes.add({ contactId: contactOf(account), text }),
      }),
      "party.note.remove": operation({
        input: z.object({ id: IN.id, version: IN.version }),
        undo: "Not silindi",
        run: ({ id, version }) => {
          party.notes.remove(id as never, version);
          return {};
        },
      }),
      "party.aging": operation({
        input: z.object({
          side: side.default("debit"),
          as_of: IN.day.optional(),
          currency: z.string().length(3).optional(),
        }),
        run: ({ as_of: asOf = clock.today(), currency, side: way }) => ({
          limits: agingLimits(),
          rows: ledger.aging({
            asOf,
            side: way,
            limits: agingLimits(),
            ...(currency === undefined ? {} : { currency }),
          }),
        }),
      }),
      "party.risk.check": operation({
        input: accountInput.extend({
          amount: z.number().int().min(0).max(1e13).default(0),
        }),
        run: ({ account, amount }) => riskOf(account, amount),
      }),
      "party.letter.respond": operation({
        input: z
          .object({
            id: IN.id,
            version: IN.version,
            response: z.enum(["agreed", "disagreed"]),
            amount: z.number().int().nullable().default(null),
            on: IN.day.optional(),
            note: IN.note,
          })
          .refine(
            ({ amount, response }) => response === "agreed" || amount !== null,
            {
              path: ["amount"],
              message: "Karşı tarafın bildirdiği bakiyeyi yazın.",
            }
          ),
        undo: "Mutabakat yanıtı",
        run: ({ amount, id, note, on = clock.today(), response, version }) => {
          letterStore.update(id, version, {
            response,
            response_amount: response === "agreed" ? null : amount,
            response_on: on,
            response_note: note,
          });
          return letters.get(id);
        },
      }),
      "party.promise.scan": operation({
        input: IN.noInput,
        write: true,
        // Nobody wrote these: they do not stop a merge from being taken back.
        run: () => party.contacts.derived(() => scanPromises()),
      }),
      "party.duplicates.find": operation({
        input: z.object({
          name: z.string().max(200).default(""),
          phone: z.string().max(40).default(""),
          tax_number: z.string().max(20).default(""),
          exclude: IN.id.nullable().default(null),
        }),
        run: ({ exclude, name, phone, tax_number: taxNumber }) =>
          party.contacts
            .suggestDuplicates({
              name,
              phone,
              taxNumber,
              excludeId: exclude === null ? null : contactOf(exclude),
            })
            .flatMap(({ contact, reasons }) => {
              const id = contacts.idOf(contact.id);
              return id === null
                ? []
                : [
                    {
                      id,
                      code: contact.code,
                      name: contact.name,
                      phone: contact.phone,
                      reasons,
                    },
                  ];
            }),
      }),
      "party.duplicates.merge": operation({
        input: z.object({ keep: IN.id, merge: IN.id, reason: IN.note }),
        write: true,
        run: ({ keep, merge, reason }) => {
          const [kept, gone] = [accountOf(keep), accountOf(merge)];
          if (kept.contactId === gone.contactId)
            refuse("INVALID", "Birleştirilecek iki ayrı cari seçin.", {
              field: "merge",
            });
          const card = party.contacts.get(gone.contactId);
          party.contacts.merge({
            keepId: kept.contactId,
            mergeId: gone.contactId,
            mergeVersion: (card as { version: number }).version,
            reason,
          });
          return { account: kept.id, name: contacts.get(kept.id)?.["name"] };
        },
      }),
      // The last card merged into this one, which can still come back.
      "party.duplicates.merged": operation({
        input: z.object({ account: IN.id }),
        run: ({ account }) => {
          const last = party.contacts.lastMerged(accountOf(account).contactId);
          return last === null ? null : { id: last.id, name: last.name };
        },
      }),
      "party.duplicates.unmerge": operation({
        input: z.object({ merge: IN.id }),
        write: true,
        run: ({ merge }) => {
          const { contact } = party.contacts.unmerge({
            mergeId: merge as ContactId,
          });
          return { account: contacts.idOf(contact.id), name: contact.name };
        },
      }),
    }),
  };
};

export type { EntryInput, PartyFaces, StatementReader };
export {
  createPartyFaces,
  createStatementReader,
  ENTRY_SOURCE,
  owedToOthers,
  partyModule,
};
