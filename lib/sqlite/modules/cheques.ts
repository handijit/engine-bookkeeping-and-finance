import { formatDay } from "@handijitcom/app-kit";
import { addDays } from "@handijitcom/date";
import type { Kurus, Rate6 } from "@handijitcom/decimal";
import type { AccountId } from "@handijitcom/domain-party";
import type {
  Cheque,
  ChequeDirection,
  ChequeEvent,
  ChequeId,
  ChequeStatus,
  TreasuryAccountId,
} from "@handijitcom/domain-treasury";
import { TREASURY_RECORD_TYPES } from "@handijitcom/domain-treasury";
import {
  CHEQUE,
  CHEQUE_STATES,
  CHEQUE_TARGET,
  chequePartySql,
  drawerSql,
  MONEY_TEXTS,
  OUTPUT,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  hasWord,
  inClause,
  operation,
  operationTable,
  rangeClause,
  readPage,
  searchOver,
  withColumns,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { isInForce, STATUTORY_LIMITS } from "@handijitcom/tr-codes";
import { z } from "zod";

import { NOTHING_TO_OPEN } from "../cancelled-names";
import { ask, hit, IN, refuse } from "../kit";
import type { BookkeepingWorld } from "../world";
import type { TreasuryFaces } from "./treasury";
import { phoneColumns } from "../list-columns";

const BASE_CURRENCY = "TRY";

/** The law's row of a subject that counts on a day; none when the table has no such row. */
const limitOn = (
  wanted: (row: (typeof STATUTORY_LIMITS)[number]) => boolean,
  day: string
): number | null =>
  STATUTORY_LIMITS.find((row) => wanted(row) && isInForce(row, day))?.value ??
  null;

/**
 * What the bank of a cheque answers for when nothing stands behind it (Law 5941 article 3): the
 * leaf's limit, or the cheque itself when it is less. Null for a note, a cheque in another
 * currency or a day whose limit is not known: the amount on the bank's paper is then typed.
 */
const bankLiabilityOf = (
  { amount, currency, kind }: Cheque,
  day: string
): number | null => {
  const limit = limitOn(
    ({ subject }) => subject === "cheque_bank_liability",
    day
  );
  return kind !== "cheque" || currency !== BASE_CURRENCY || limit === null
    ? null
    : Math.min(limit, amount);
};

/** The last day a cheque drawn and paid in one place is presented (Law 6102 article 796). */
const presentedUntil = ({ dueDate, kind }: Cheque): string | null => {
  const days = limitOn(({ code }) => code === "cheque-same-place", dueDate);
  return kind !== "cheque" || days === null ? null : addDays(dueDate, days);
};

const PLACE = `CASE q.location
  WHEN 'party' THEN COALESCE(${chequePartySql("q", "location_party")}, '')
  ELSE ${Object.entries(MONEY_TEXTS.chequeLocations)
    .filter(([location]) => location !== "party")
    .reduce(
      (sql, [location, label]) => `${sql} WHEN '${location}' THEN '${label}'`,
      "CASE q.location"
    )} END || COALESCE(' · ' || bank.name, '') END`;
const SELECT = `q.id, q.version, q.created_at, q.updated_at, q.deleted_at,
  q.serial_no AS number, q.kind, q.direction, q.party_account_id AS account,
  COALESCE(${chequePartySql("q")}, '') AS party_name,
  COALESCE(${drawerSql("q", chequePartySql("q"))}, '') AS drawer,
  COALESCE(q.bank_name, '') AS bank, COALESCE(q.branch, '') AS branch, q.due_date, q.amount,
  q.currency, ${PLACE} AS place, q.status, COALESCE(q.note, '') AS note`;
const FROM = `treasury_cheque q LEFT JOIN treasury_account bank ON bank.id = q.location_account_id`;
/**
 * A word in the cheque's own text or in its cari's card. The cards are found once and not for each
 * cheque: CROSS JOIN reads them before their accounts, the order from the index that holds the text.
 */
const FOUND_BY = [
  hasWord("q.search"),
  `q.party_account_id IN (SELECT held.id FROM party_contact card
    CROSS JOIN party_account held ON held.contact_id = card.id AND held.deleted_at IS NULL
    WHERE card.deleted_at IS NULL AND ${hasWord("card.search")}
    ORDER BY card.name_sort LIMIT -1)`,
];
const SORTS: Readonly<Record<string, string>> = {
  number: "q.serial_no",
  amount: "q.amount_base",
};

const optional = (longest: number) =>
  z
    .string()
    .trim()
    .max(longest)
    .nullable()
    .default(null)
    .transform((text) => text || null);

/** `cheques`: the cheques and notes taken and given, their steps, bordros and printed forms. */
const chequesModule = (
  world: BookkeepingWorld,
  { openAccount }: TreasuryFaces
): OperationTable => {
  const {
    clock,
    data,
    operations,
    outputs,
    party,
    read,
    record,
    registry,
    settle,
    treasury,
  } = world;

  const readOnly = (): never =>
    refuse(
      "WRONG_STATUS",
      "Çek ve senet elle değişmez; son adımını geri alıp yeniden yazın."
    );
  const cheques: RecordService = {
    list: ({ filters, limit, offset, search, sort }) => {
      const way = sort.direction === "desc" ? "DESC" : "ASC";
      return readPage(data.db, {
        select: SELECT,
        from: FROM,
        where: allOf([
          { sql: "q.deleted_at IS NULL", params: [] },
          searchOver(FOUND_BY, search),
          inClause("q.status", filters["status"]),
          inClause("q.direction", filters["direction"]),
          inClause("q.kind", filters["kind"]),
          inClause("q.party_account_id", filters["account"]),
          rangeClause("q.due_date", filters["date"] ?? {}),
        ]),
        orderBy: `${SORTS[sort.field] ?? "q.due_date"} ${way}, q.due_date, q.id`,
        offset,
        limit,
      });
    },
    get: (id) =>
      read.one(
        `SELECT ${SELECT} FROM ${FROM} WHERE q.id = ? AND q.deleted_at IS NULL`,
        id
      ) ?? null,
    save: readOnly,
    remove: readOnly,
  };
  registry.sources.push({
    module: "cheques",
    find: (search, limit) =>
      cheques
        .list({
          search,
          filters: {},
          sort: { field: "due_date", direction: "asc" },
          offset: 0,
          limit,
        })
        .rows.map((row) =>
          hit(
            "cheque",
            row.id,
            `${MONEY_TEXTS.chequeKinds[row.kind as Cheque["kind"]]} ${row.number as string}`,
            row.party_name as string
          )
        ),
  });
  registry.statementSources.set(TREASURY_RECORD_TYPES.chequeEvent, (step) => {
    const { id, kind, number, stands } = read.one<{
      id: string;
      kind: Cheque["kind"];
      number: string;
      stands: number;
    }>(
      `SELECT q.id, q.kind, q.serial_no AS number,
          q.deleted_at IS NULL AS stands FROM treasury_cheque_event e
        JOIN treasury_cheque q ON q.id = e.cheque_id WHERE e.id = ?`,
      step
    ) as { id: string; kind: Cheque["kind"]; number: string; stands: number };
    return {
      document: stands === 1 ? CHEQUE_TARGET : NOTHING_TO_OPEN,
      documentId: id,
      number,
      label: `${MONEY_TEXTS.chequeKinds[kind]} ${number}`,
      type: MONEY_TEXTS.chequeKinds[kind],
    };
  });

  const accountOf = (id: string) =>
    party.accounts.get(id as AccountId) ??
    refuse("NOT_FOUND", "Cari bulunamadı.", { field: "account" });
  /** The debts of everyone a step touched are matched again. */
  const settleAll = (rows: readonly Cheque[]): void => {
    for (const account of new Set(
      rows.flatMap(({ locationPartyAccountId, partyAccountId }) => [
        partyAccountId,
        locationPartyAccountId,
      ])
    ))
      if (account !== null) settle(account);
  };

  const entryInput = z.object({
    account: IN.id,
    date: IN.day.optional(),
    // A cheque is in the cari's own currency, as money is.
    rate: z.number().int().positive().nullable().default(null),
    note: optional(300),
    items: z
      .array(
        z
          .object({
            kind: z.enum(["cheque", "promissory_note"]),
            number: z.string().trim().min(1, "Evrak numarasını yazın.").max(40),
            due_date: IN.day,
            amount: IN.amount,
            bank: optional(120),
            branch: optional(120),
            drawer: optional(120),
            issue_date: IN.day.nullable().default(null),
            note: optional(300),
          })
          .refine(({ bank, kind }) => kind !== "cheque" || bank !== null, {
            path: ["bank"],
            message: "Çekin bankasını yazın.",
          })
      )
      .min(1, "En az bir çek ya da senet yazın.")
      .max(200),
    accept: IN.accept,
  });
  const enter = (
    direction: ChequeDirection,
    {
      accept,
      account,
      date = clock.today(),
      items,
      note,
      rate,
    }: z.output<typeof entryInput>
  ) => {
    const { currency, id } = accountOf(account);
    const isForeign = currency !== BASE_CURRENCY;
    if (isForeign && rate === null)
      refuse(
        "INVALID",
        `${currency} carisinde kur gerekir: 1 ${currency} kaç lira?`,
        { field: "rate" }
      );
    const late = items.find(({ due_date: due }) => due < date);
    ask(
      accept,
      "past_due",
      late === undefined
        ? null
        : `${late.number} numaralı evrakın vadesi ${formatDay(late.due_date)}, geçmiş bir gün. Doğru mu?`
    );
    const { batch, cheques: entered } = treasury.enterCheques({
      direction,
      date,
      partyAccountId: id,
      note,
      items: items.map(
        ({ amount, bank, drawer, due_date, issue_date, number, ...item }) => ({
          ...item,
          serialNo: number,
          dueDate: due_date,
          issueDate: issue_date,
          amount: amount as Kurus,
          currency,
          ...(isForeign ? { rate: rate as Rate6, rateDate: date } : {}),
          bankName: item.kind === "cheque" ? bank : null,
          drawerName: drawer,
        })
      ),
    });
    settleAll(entered);
    outputs.render({ output: OUTPUT.bordro, record: batch.id });
    return {
      bordro: batch.id,
      number: batch.number,
      ids: entered.map(({ id: each }) => each),
    };
  };

  const nameOfBank = (id: TreasuryAccountId | null): string | null =>
    id === null ? null : treasury.getAccount(id).name;
  /** Whom a step gave the cheque to, as its bordro named them. */
  const partyOf = ({ batchId }: ChequeEvent): string | null =>
    batchId === null
      ? null
      : (read.one<{ name: string | null }>(
          "SELECT party_name AS name FROM treasury_batch WHERE id = ?",
          batchId
        )?.name ?? null);

  return {
    ...record(CHEQUE as never, withColumns(cheques, phoneColumns(world))),
    ...operationTable(operations, "cheques", {
      // Written into the cari's ledger, so taken back by `cheques.takeBack`, not by undo.
      "cheques.receive": operation({
        input: entryInput,
        write: true,
        run: (input) => enter("received", input),
      }),
      "cheques.issue": operation({
        input: entryInput,
        write: true,
        run: (input) => enter("issued", input),
      }),
      "cheques.move": operation({
        input: z.object({
          ids: z
            .array(IN.id)
            .min(1, "En az bir çek ya da senet seçin.")
            .max(200),
          to: z.enum(
            CHEQUE_STATES.map(({ value }) => value) as [
              ChequeStatus,
              ...ChequeStatus[],
            ]
          ),
          date: IN.day.optional(),
          /** The bank it is left at, or the till or bank its money goes in or out of. */
          place: IN.id.nullable().default(null),
          /** The cari it is endorsed to. */
          account: IN.id.nullable().default(null),
          fee: IN.amount.nullable().default(null),
          rate: z.number().int().positive().nullable().default(null),
          bank_note: optional(200),
          bank_liability: z
            .number()
            .int()
            .min(0)
            .max(1e13)
            .nullable()
            .default(null),
          note: optional(300),
        }),
        write: true,
        run: ({
          account,
          bank_liability: bankLiability,
          bank_note: bankNote,
          date = clock.today(),
          fee,
          ids,
          note,
          place,
          rate,
          to,
        }) => {
          const before = ids.map(
            (id) => treasury.getCheque(id as ChequeId).cheque
          );
          const [first] = before as [Cheque];
          if (
            to === "bounced" &&
            before.some(({ kind }) => kind === "cheque")
          ) {
            if (before.length > 1)
              refuse(
                "INVALID",
                "Karşılıksız çeki tek tek işleyin; her birinin banka şerhi ayrıdır.",
                { field: "ids" }
              );
            if (bankNote === null)
              refuse("INVALID", "Bankanın çeke yazdığı şerhi yazın.", {
                field: "bank_note",
              });
            if (bankLiability === null)
              refuse(
                "INVALID",
                "Bankanın ödemekle yükümlü olduğu tutarı yazın; ödemiyorsa 0 yazın.",
                { field: "bank_liability" }
              );
          }
          const endorsee = account === null ? null : accountOf(account);
          if (
            endorsee !== null &&
            before.some(({ currency }) => currency !== endorsee.currency)
          )
            refuse(
              "INVALID",
              `${first.currency} cinsinden bir cari seçin; evrak kendi para biriminde ciro edilir.`,
              { field: "account" }
            );
          const { batch, cheques: moved } = treasury.transitionCheques({
            chequeIds: before.map(({ id }) => id),
            to,
            date,
            accountId: place === null ? null : openAccount(place).id,
            partyAccountId: endorsee?.id ?? null,
            fee: fee as Kurus | null,
            rate: rate as Rate6 | null,
            rateDate: rate === null ? null : date,
            bankNote,
            bankLiability: bankLiability as Kurus | null,
            note,
          });
          settleAll([...before, ...moved]);
          outputs.render({ output: OUTPUT.bordro, record: batch.id });
          return { bordro: batch.id, number: batch.number };
        },
      }),
      "cheques.takeBack": operation({
        input: z.object({ id: IN.id, reason: optional(300) }),
        write: true,
        run: ({ id, reason }) => {
          const { cheque } = treasury.getCheque(id as ChequeId);
          const after = treasury.takeBackChequeStep(cheque.id, { reason });
          settleAll([cheque, ...(after === null ? [] : [after.cheque])]);
          // Null when the entry itself was taken back: the cheque is in no list now.
          return { status: after?.cheque.status ?? null };
        },
      }),
      "cheques.view": operation({
        input: z.object({ id: IN.id }),
        run: ({ id }) => {
          const { cheque, endorsements, events, next } = treasury.getCheque(
            id as ChequeId
          );
          const takenBack = new Set(events.map(({ reverses }) => reverses));
          const named = read.one<
            Pick<Cheque, "locationPartyName" | "partyName">
          >(
            `SELECT ${chequePartySql("q")} AS partyName,
                ${chequePartySql("q", "location_party")} AS locationPartyName
              FROM treasury_cheque q WHERE q.id = ?`,
            id
          );
          return {
            cheque: { ...cheque, ...named },
            endorsements,
            next,
            presentedUntil: presentedUntil(cheque),
            bankLiability: bankLiabilityOf(cheque, clock.today()),
            events: events.map((event) => ({
              id: event.id,
              date: event.date,
              status: event.toStatus,
              bordro: event.batchId,
              place: nameOfBank(event.accountId),
              party: partyOf(event),
              bankNote: event.bankNote,
              bankLiability: event.bankLiability,
              note: event.note,
              /** Taken back since, or itself the taking back of another. */
              isTakenBack: takenBack.has(event.id),
              isReversal: event.reverses !== null,
            })),
          };
        },
      }),
    }),
  };
};

export { chequesModule };
