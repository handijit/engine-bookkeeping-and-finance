import { formatDay, formatMoney } from "@handijitcom/app-kit";
import type { Kurus, Pct2, Rate6 } from "@handijitcom/decimal";
import type {
  Account,
  AccountKind,
  CashSession,
  Category,
  CategoryId,
  CategoryKind,
  Movement,
  MovementId,
  MovementListRow,
  SessionId,
  TreasuryAccountId,
} from "@handijitcom/domain-treasury";
import {
  CREDIT_ACCOUNT_KINDS,
  TREASURY_TEXTS,
} from "@handijitcom/domain-treasury";
import { accountRecord } from "@handijitcom/domain-treasury/sqlite";
import { uniqueKey } from "@handijitcom/data";
import {
  CASH_CATEGORY,
  CASH_MOVEMENT,
  MONEY_ACCOUNT,
  MONEY_ACCOUNT_KINDS,
  MONEY_KINDS,
  MONEY_TEXTS,
  OUTPUT,
  TREASURY_WORDS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  fieldOf,
  operation,
  operationTable,
  textOf,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { createDiscountReturns } from "../discount-returns";
import { ask, hit, IN, refuse } from "../kit";
import type { BookkeepingWorld } from "../world";

const KINDS = MONEY_ACCOUNT_KINDS.map(({ value }) => value) as AccountKind[];
const KIND_LABELS: ReadonlyMap<string, string> = new Map(
  MONEY_ACCOUNT_KINDS.map(({ label, value }) => [value, label])
);
/** The closed days are read whole, this many at a time. */
const SESSIONS_READ = 500;
/** The movements the income and expense list is made of, a corrected one's counterpart too. */
const LISTED_KINDS = ["income", "expense", "bank_charge", "adjustment"];

const isCredit = (kind: string): boolean =>
  CREDIT_ACCOUNT_KINDS.includes(kind as AccountKind);

/** Income or an expense as it is written: into which account, for what. */
type CashEntry = {
  readonly account: string;
  readonly kind: string;
  readonly category: string;
  readonly amount: number;
  readonly date: string;
  readonly vatRate: number | null;
  readonly rate: number | null;
  readonly partyName: string | null;
  readonly documentRef: string | null;
  readonly description: string | null;
  /** What it was written for (a planned payment); none by hand. */
  readonly source?: { readonly type: string; readonly id: string };
  /** The questions the user said yes to. */
  readonly accept?: readonly string[];
};

/** What the other modules call inside their own transaction. */
type TreasuryFaces = {
  /**
   * An account money is about to move in or out of. A till is opened first when its day is
   * closed: money that moved while it was closed would show as a difference at its next count.
   */
  readonly openAccount: (id: string) => Account;
  /** Writes income or an expense. */
  readonly entryWithin: (entry: CashEntry) => Movement;
  /** Takes a movement back with the discount it earned; the lines it wrote. */
  readonly takeBackWithin: (
    id: string,
    options?: {
      readonly reason?: string | null;
      /** The money goes back from another till or bank: it is asked if that one holds less. */
      readonly account?: string | null;
      /** The questions the user said yes to. */
      readonly accept?: readonly string[];
    }
  ) => readonly Movement[];
};

const createTreasuryFaces = (world: BookkeepingWorld): TreasuryFaces => {
  const { billingSchedule, clock, registry, settle, treasury } = world;
  const discountReturns = createDiscountReturns(world);
  const openAccount = (id: string): Account => {
    const account =
      treasury
        .listAccounts({ includeInactive: true })
        .find((each) => each.id === id) ??
      refuse("NOT_FOUND", "Kasa ya da banka bulunamadı.", { field: "account" });
    if (!account.isActive)
      refuse("WRONG_STATUS", `${account.name} kullanımda değil.`, {
        field: "account",
      });
    if (account.kind === "cash" && treasury.currentSession(account.id) === null)
      treasury.openSession({ accountId: account.id, date: clock.today() });
    return account;
  };
  const entryWithin = (entry: CashEntry): Movement => {
    const account = openAccount(entry.account);
    if (account.currency !== "TRY" && entry.rate === null)
      refuse(
        "INVALID",
        `${account.currency} hesabında kur gerekir: 1 ${account.currency} kaç lira?`,
        { field: "rate" }
      );
    const wanted = entry.kind === "income" ? "income" : "expense";
    if (
      !treasury
        .listCategories({ kind: wanted })
        .some(({ id }) => id === entry.category)
    )
      refuse(
        "INVALID",
        wanted === "income" ? "Bir gelir türü seçin." : "Bir gider türü seçin.",
        { field: "category" }
      );
    return treasury.recordMovement({
      accept: entry.accept ?? [],
      accountId: account.id,
      kind: entry.kind,
      amount: entry.amount as Kurus,
      date: entry.date,
      categoryId: entry.category as CategoryId,
      vatRate: entry.vatRate as Pct2 | null,
      partyName: entry.partyName,
      documentRef: entry.documentRef,
      description: entry.description,
      sourceType: entry.source?.type ?? null,
      sourceId: entry.source?.id ?? null,
      ...(account.currency === "TRY"
        ? {}
        : { rate: entry.rate as Rate6, rateDate: entry.date }),
    });
  };
  /** Asks when an account was taken below nothing by `needed` leaving it. */
  const askOfShort = (
    id: TreasuryAccountId,
    needed: number,
    accept: readonly string[]
  ): void => {
    const { allowNegative, balance, currency, name } = treasury.getAccount(id);
    const money = (amount: number): string =>
      formatMoney(amount as Kurus, currency);
    ask(
      accept,
      "insufficient_balance",
      balance >= 0 || allowNegative
        ? null
        : TREASURY_TEXTS.errors.INSUFFICIENT_BALANCE.replace("{name}", name)
            .replace("{balance}", money(balance + needed))
            .replace("{needed}", money(needed))
    );
  };
  const takeBackWithin: TreasuryFaces["takeBackWithin"] = (
    id,
    { accept = [], account = null, reason = null } = {}
  ) => {
    const { accountId, groupId, partyAccountId, partyMovementId } =
      treasury.getMovement(id as MovementId);
    // The discount it earned goes with it.
    if (partyMovementId !== null)
      discountReturns.follow(partyMovementId, () =>
        billingSchedule.reverseCharges({
          paymentId: partyMovementId,
          date: clock.today(),
        })
      );
    const written = treasury.takeBack(id as MovementId, {
      reason,
      accountId: account as TreasuryAccountId | null,
    });
    // A mistake moved no money and is not asked about; what leaves a till it never came into does.
    if (groupId === null)
      for (const { accountId: from, amount } of written)
        if (from === account && from !== accountId && amount < 0)
          askOfShort(from, -amount, accept);
    for (const undo of registry.takenBack) undo(id);
    // What it had closed is owed again; the cari's other money may close it.
    if (partyAccountId !== null) settle(partyAccountId);
    return written;
  };
  return { openAccount, entryWithin, takeBackWithin };
};

/** `treasury`: the tills, banks and cards, income and expense, transfers and the day end. */
const treasuryModule = (
  world: BookkeepingWorld,
  { entryWithin, openAccount, takeBackWithin }: TreasuryFaces
): OperationTable => {
  const { clock, operations, outputs, read, record, registry, treasury } =
    world;

  // --- Kasa ve banka ----------------------------------------------------------------------
  const base = accountRecord(treasury, {
    kinds: KINDS,
    texts: TREASURY_WORDS,
    today: clock.today,
  });
  type Row = NonNullable<ReturnType<typeof base.get>>;
  const withCredit = (row: Row) => {
    const id = row.id as TreasuryAccountId;
    const detail = isCredit(row["kind"] as string)
      ? treasury.getCreditDetail(id)
      : null;
    const limit = row["credit_limit"] as number | null;
    return {
      ...row,
      interest_rate: detail?.interestRate ?? null,
      renewal_on: detail?.renewalOn ?? null,
      available:
        limit === null || row["kind"] === "pos"
          ? null
          : limit + (row["balance"] as number),
    };
  };
  /** Whether a record of another package names the account. */
  const isNamed = (id: string): boolean =>
    read.one(
      `SELECT 1 FROM billingschedule_recurring_task
          WHERE deleted_at IS NULL AND json_extract(template, '$.place') = ?
        UNION ALL SELECT 1 FROM matching_statement_import
          WHERE deleted_at IS NULL AND account_id = ?
        UNION ALL SELECT 1 FROM matching_rule WHERE deleted_at IS NULL AND account_id = ?`,
      id,
      id,
      id
    ) !== undefined;
  const accounts: RecordService = {
    ...base,
    list: (query) => {
      const { rows, total } = base.list(query);
      return { rows: rows.map(withCredit), total };
    },
    get: (id) => {
      const row = base.get(id);
      return row === null ? null : withCredit(row);
    },
    // An import taken back removes the account whole, unless something else names it by now.
    undoInsert: (row) => {
      if (isNamed(row.id))
        refuse(
          "CONFLICT",
          "Bu hesabı tekrarlayan bir kayıt, bir ekstre ya da bir eşleştirme kuralı kullanıyor."
        );
      base.undoInsert(row);
    },
    save: ({ id, values, version }, previous) => {
      const {
        interest_rate: interest,
        renewal_on: renewal,
        ...account
      } = values;
      const kind = (account["kind"] ?? previous?.["kind"]) as string;
      if (kind === "cash" && account["allow_negative"] === true)
        refuse("INVALID", "Kasada olandan fazlası çıkmaz.", {
          field: "allow_negative",
        });
      const saved = base.save(
        {
          id,
          version,
          values:
            // The program sees only what is written into it: a bank may hold more than it knows.
            previous === null && kind === "bank"
              ? { allow_negative: true, ...account }
              : account,
        },
        previous as Row | null
      );
      if (isCredit(kind)) {
        const owner = saved as TreasuryAccountId;
        const detail = treasury.getCreditDetail(owner);
        treasury.saveCreditDetail(
          owner,
          {
            limit: treasury.getAccount(owner).creditLimit,
            interestRate: (interest === undefined
              ? (detail?.interestRate ?? null)
              : interest) as Pct2 | null,
            renewalOn: (renewal === undefined
              ? (detail?.renewalOn ?? null)
              : renewal) as string | null,
          },
          detail?.version
        );
      }
      return saved;
    },
  };

  // --- Gelir ve gider türü ----------------------------------------------------------------
  const categoryRow = (category: Category) => ({
    id: category.id as string,
    version: category.version,
    created_at: category.createdAt,
    updated_at: category.updatedAt,
    deleted_at: null,
    name: category.name,
    kind: category.kind,
    parent: category.parentId,
    accounting_code: category.accountingCode,
    path: category.path,
  });
  const categories: RecordService = {
    list: ({ filters, limit, offset, search }) => {
      const wanted = uniqueKey(search);
      const kinds = (filters.kind ?? []) as readonly string[];
      const rows = treasury
        .listCategories()
        .filter(
          ({ kind, path }) =>
            uniqueKey(path).includes(wanted) &&
            (kinds.length === 0 || kinds.includes(kind))
        );
      return {
        rows: rows.slice(offset, offset + limit).map(categoryRow),
        total: rows.length,
      };
    },
    get: (id) => {
      const found = treasury.listCategories().find((each) => each.id === id);
      return found === undefined ? null : categoryRow(found);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const kind = value("kind") as CategoryKind;
      const card = {
        name: (value("name") as string).trim(),
        parentId: (value("parent") ?? null) as CategoryId | null,
        accountingCode: (value("accounting_code") ?? null) as string | null,
      };
      if (id === null) {
        // One removed before comes back with the movements it had.
        const gone = treasury
          .listCategories({ includeInactive: true })
          .find(
            (each) =>
              !each.isActive &&
              each.kind === kind &&
              each.parentId === card.parentId &&
              uniqueKey(each.name) === uniqueKey(card.name)
          );
        return gone === undefined
          ? treasury.createCategory({ kind, ...card }).id
          : treasury.updateCategory(gone.id, gone.version, {
              ...card,
              isActive: true,
            }).id;
      }
      if (previous?.["kind"] !== kind)
        refuse("INVALID", "Gelir ya da gider olduğu sonradan değişmez.", {
          field: "kind",
        });
      return treasury.updateCategory(id as CategoryId, version as number, card)
        .id;
    },
    // Its movements keep its name: it only stops being offered.
    remove: ({ id, version }) => {
      treasury.updateCategory(id as CategoryId, version, { isActive: false });
    },
  };

  // --- Gelir ve gider ---------------------------------------------------------------------
  const pathsOf = (): ReadonlyMap<string, string> =>
    new Map(
      treasury
        .listCategories({ includeInactive: true })
        .map(({ id, path }) => [id, path])
    );
  /** What it was for, and what it is: a transfer or a count's gap is for nothing. */
  const namesOf = (
    { categoryId, kind }: MovementListRow,
    paths: ReadonlyMap<string, string>
  ): { readonly category: string | null; readonly kind: string } => ({
    category: paths.get(categoryId as string) ?? null,
    kind: MONEY_TEXTS.movementKinds[kind] as string,
  });
  const movementRow = (
    movement: MovementListRow,
    paths: ReadonlyMap<string, string>
  ) => ({
    id: movement.id as string,
    version: 1,
    created_at: movement.createdAt,
    updated_at: movement.createdAt,
    deleted_at: null,
    account: movement.accountId,
    date: movement.date,
    kind: movement.kind,
    category: movement.categoryId,
    amount: Math.abs(movement.amount),
    vat_rate: movement.vatRate,
    rate: movement.currency === "TRY" ? null : movement.rate,
    party_name: movement.partyName,
    document_ref: movement.documentRef,
    description: movement.description,
    account_name: movement.accountName,
    category_name: namesOf(movement, paths).category,
    kind_name: namesOf(movement, paths).kind,
    currency: movement.currency,
    money_in: movement.amount > 0 ? movement.amount : null,
    money_out: movement.amount < 0 ? -movement.amount : null,
  });
  const one = (id: string): MovementListRow | undefined =>
    treasury.movements({ ids: [id as MovementId] }).rows[0];
  const cashMovements: RecordService = {
    list: ({ countLimit, filters, limit, offset, search }) => {
      const { from = null, to = null } = (filters.date ?? {}) as {
        from?: string | null;
        to?: string | null;
      };
      const [account] = (filters.account ?? []) as TreasuryAccountId[];
      const wanted = (filters.category ?? []) as CategoryId[];
      const { rows, ...count } = treasury.movements({
        kinds: LISTED_KINDS,
        onlyStanding: true,
        search,
        from,
        to,
        accountId: account ?? null,
        categoryIds: wanted.length === 0 ? null : wanted,
        offset,
        limit,
        ...(countLimit === undefined ? {} : { countLimit }),
      });
      const paths = pathsOf();
      return { rows: rows.map((row) => movementRow(row, paths)), ...count };
    },
    get: (id) => {
      const found = one(id);
      return found === undefined || !LISTED_KINDS.includes(found.kind)
        ? null
        : movementRow(found, pathsOf());
    },
    save: ({ id, values }, previous) => {
      if (id !== null)
        refuse(
          "WRONG_STATUS",
          "Yazılmış hareket değişmez; geri alıp yeniden yazın."
        );
      const value = fieldOf(values, previous);
      const text = (name: string): string | null =>
        textOf(value(name)).trim() || null;
      return entryWithin({
        account: value("account") as string,
        kind: value("kind") as string,
        category: value("category") as string,
        amount: value("amount") as number,
        date: value("date") as string,
        vatRate: (value("vat_rate") ?? null) as number | null,
        rate: (value("rate") ?? null) as number | null,
        partyName: text("party_name"),
        documentRef: text("document_ref"),
        description: text("description"),
      }).id;
    },
    remove: ({ id }) => {
      treasury.takeBack(id as MovementId);
    },
  };

  registry.sources.push({
    module: "treasury",
    find: (search, limit) =>
      treasury
        .listAccounts({ search })
        .slice(0, limit)
        .map(({ id, kind, name }) =>
          hit("money_account", id, name, KIND_LABELS.get(kind) as string)
        ),
  });

  // --- Operations -------------------------------------------------------------------------
  const optionalText = z
    .string()
    .trim()
    .max(300)
    .nullable()
    .default(null)
    .transform((text) => text || null);
  const rate = z.number().int().positive().nullable().default(null);
  const tills = (): Account[] => treasury.listAccounts({ kind: "cash" });
  /** The days closed, the last one first. */
  const closedSessions = (): CashSession[] => {
    const sessions: CashSession[] = [];
    for (;;) {
      const { rows, total } = treasury.listSessions({
        offset: sessions.length,
        limit: SESSIONS_READ,
      });
      sessions.push(...rows);
      if (rows.length === 0 || sessions.length >= total)
        return sessions.filter(({ closingDate }) => closingDate !== null);
    }
  };

  return {
    ...record(MONEY_ACCOUNT as never, accounts),
    ...record(CASH_CATEGORY as never, categories),
    ...record(CASH_MOVEMENT as never, cashMovements),
    ...operationTable(operations, "treasury", {
      // What stands where, for the list's head and Bugün.
      "treasury.overview": operation({
        input: IN.noInput,
        run: () => {
          const held = new Map<string, number>();
          for (const { balance, currency, kind } of treasury.listAccounts())
            if (MONEY_KINDS.includes(kind))
              held.set(currency, (held.get(currency) ?? 0) + balance);
          return {
            totals: [...held].map(([currency, balance]) => ({
              currency,
              balance,
            })),
            openTills: tills().filter(
              ({ id }) => treasury.currentSession(id) !== null
            ).length,
          };
        },
      }),
      "treasury.quickExpense": operation({
        input: z.object({
          account: IN.id,
          category: IN.id,
          amount: IN.amount,
          kind: z.enum(["income", "expense", "bank_charge"]).default("expense"),
          date: IN.day.optional(),
          vat_rate: z
            .number()
            .int()
            .min(0)
            .max(10_000)
            .nullable()
            .default(null),
          rate,
          party_name: optionalText,
          document_ref: optionalText,
          description: optionalText,
          accept: IN.accept,
        }),
        // Taken back by its counter-line (`treasury.movement.takeBack`), not by undo.
        write: true,
        run: ({
          date = clock.today(),
          document_ref: documentRef,
          party_name: partyName,
          vat_rate: vatRate,
          ...entry
        }) => ({
          id: entryWithin({
            ...entry,
            date,
            documentRef,
            partyName,
            vatRate,
          }).id,
        }),
      }),
      "treasury.transfer": operation({
        input: z.object({
          from: IN.id,
          to: IN.id,
          amount: IN.amount,
          to_amount: IN.amount.nullable().default(null),
          from_rate: rate,
          to_rate: rate,
          date: IN.day.optional(),
          description: optionalText,
          accept: IN.accept,
        }),
        write: true,
        run: ({
          accept,
          amount,
          date = clock.today(),
          description,
          from,
          from_rate: fromRate,
          to,
          to_amount: toAmount,
          to_rate: toRate,
        }) => {
          if (from === to)
            refuse(
              "INVALID",
              "Paranın gideceği başka bir kasa ya da banka seçin.",
              {
                field: "toAccountId",
              }
            );
          const [out] = treasury.transfer({
            accept,
            fromAccountId: openAccount(from).id,
            toAccountId: openAccount(to).id,
            amount: amount as Kurus,
            date,
            description,
            ...(toAmount === null ? {} : { toAmount: toAmount as Kurus }),
            ...(fromRate === null ? {} : { fromRate: fromRate as Rate6 }),
            ...(toRate === null ? {} : { toRate: toRate as Rate6 }),
          });
          return { id: (out as Movement).id };
        },
      }),
      // The last lines first: a page opens with what happened lately.
      "treasury.account.statement": operation({
        input: z.object({
          account: IN.id,
          from: IN.day.nullable().default(null),
          to: IN.day.nullable().default(null),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(1000).default(100),
        }),
        run: ({ account, ...range }) =>
          treasury.statement({
            accountId: account as TreasuryAccountId,
            newestFirst: true,
            ...range,
          }),
      }),
      "treasury.movement.view": operation({
        input: z.object({ id: IN.id }),
        run: ({ id }) => {
          const movement =
            one(id) ?? refuse("NOT_FOUND", "Hareket bulunamadı.");
          const { category, kind } = namesOf(movement, pathsOf());
          return {
            ...movement,
            categoryName: category,
            kindName: kind,
            // The cari it was taken from or paid to: its receipt is printed for it.
            partyAccountId: treasury.getMovement(movement.id).partyAccountId,
          };
        },
      }),
      "treasury.movement.takeBack": operation({
        input: z.object({
          id: IN.id,
          reason: optionalText,
          account: IN.id.nullable().default(null),
          accept: IN.accept,
        }),
        write: true,
        run: ({ accept, account, id, reason }) =>
          takeBackWithin(id, { accept, account, reason }).map((movement) => ({
            id: movement.id,
          })),
      }),
      "treasury.session.read": operation({
        input: IN.noInput,
        run: () => {
          const all = treasury.listAccounts();
          return {
            tills: tills().map(({ currency, id }) => {
              const session = treasury.currentSession(id);
              return {
                accountId: id,
                summary:
                  session === null ? null : treasury.sessionSummary(session.id),
                count: "denominations",
                handoverTo: all
                  .filter(
                    (other) =>
                      other.id !== id &&
                      other.currency === currency &&
                      (other.kind === "cash" || other.kind === "bank")
                  )
                  .map((other) => ({ id: other.id, name: other.name })),
              };
            }),
          };
        },
      }),
      "treasury.session.open": operation({
        input: z.object({ accounts: z.array(IN.id).min(1).max(100) }),
        write: true,
        run: ({ accounts: ids }) => {
          for (const id of ids) openAccount(id);
          return {};
        },
      }),
      "treasury.session.close": operation({
        input: z.object({
          counts: z
            .array(
              z.object({
                session: IN.id,
                counted: z.number().int().min(0).max(1e13),
                breakdown: z
                  .array(
                    z.object({
                      value: z.number().int().positive(),
                      count: z.number().int().min(0),
                    })
                  )
                  .nullable()
                  .default(null),
                note: optionalText,
                handover: IN.id.nullable().default(null),
              })
            )
            .min(1),
          accept: IN.accept,
        }),
        write: true,
        run: ({ accept, counts }) => {
          const closed = treasury.closeSessions(
            counts.map(({ breakdown, counted, handover, note, session }) => ({
              accept,
              sessionId: session as SessionId,
              date: clock.today(),
              counted: counted as Kurus,
              note,
              ...(breakdown === null ? {} : { breakdown: breakdown as never }),
              ...(handover === null
                ? {}
                : { handover: { accountId: openAccount(handover).id } }),
            }))
          );
          // Kept as it reads now: a report printed again says what was counted that day.
          for (const { id } of closed)
            outputs.render({ output: OUTPUT.cashClose, record: id });
          return closed.map(({ difference, id }) => ({ id, difference }));
        },
      }),
      // The till was counted wrong, or closed too early: its day goes on from where it was.
      "treasury.session.reopen": operation({
        input: z.object({ session: IN.id }),
        write: true,
        run: ({ session }) => ({
          id: treasury.reopenSession(session as SessionId).id,
        }),
      }),
      "treasury.session.list": operation({
        input: z.object({
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(200).default(50),
          search: z.string().max(200).default(""),
        }),
        run: ({ limit, offset, search }) => {
          const names = new Map(
            treasury
              .listAccounts({ includeInactive: true })
              .map(({ currency, id, name }) => [id, { currency, name }])
          );
          const wanted = search.trim().toLocaleLowerCase("tr-TR");
          // A day still open has no report yet: the closed ones are found, then counted.
          const found = closedSessions()
            .map((session) => ({ ...session, ...names.get(session.accountId) }))
            .filter(({ closingDate, name }) =>
              `${formatDay(closingDate as string)} ${name as string}`
                .toLocaleLowerCase("tr-TR")
                .includes(wanted)
            );
          // The last closing of each till is the one that can be taken back.
          const last = new Set<string>();
          const tillsSeen = new Set<string>();
          for (const { accountId, id } of closedSessions())
            if (!tillsSeen.has(accountId)) {
              tillsSeen.add(accountId);
              last.add(id);
            }
          return {
            rows: found
              .slice(offset, offset + limit)
              .map((row) => ({ ...row, isLast: last.has(row.id) })),
            total: found.length,
          };
        },
      }),
    }),
  };
};

export type { CashEntry, TreasuryFaces };
export { createTreasuryFaces, treasuryModule };
