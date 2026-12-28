import { uniqueKey } from "@handijitcom/data";
import { addDays, daysBetween } from "@handijitcom/date";
import type { AccountId } from "@handijitcom/domain-party";
import type {
  Account,
  MovementId,
  TreasuryAccountId,
} from "@handijitcom/domain-treasury";
import {
  DUE_SQL,
  MATCH_RULE,
  statementColumn,
  STATEMENT_COLUMNS,
  STATEMENT_LINE,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type {
  RecordImportCommit,
  RecordImportReport,
  RecordImportUndo,
  RecordService,
} from "@handijitcom/engine-kit";
import {
  fieldOf,
  operation,
  operationTable,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { readStatement } from "@handijitcom/matching";
import type {
  LineDecision,
  LineSuggestion,
  MatchRuleRecord,
  MatchTarget,
  StatementLine,
  StatementLineInput,
  StatementLineStatus,
} from "@handijitcom/matching";
import { z } from "zod";

import { HAPPENED, IN, refuse } from "../kit";
import type { BookkeepingWorld } from "../world";
import type { BillingFaces } from "./billing";
import type { TreasuryFaces } from "./treasury";

const DOCUMENT_SOURCE = "commercialdocument.document";
/** How far apart the bank and the program may date the same money. */
const DAYS_APART = 5;
/** How far apart they may be when the user points at the money. */
const DAYS_ASKED = 45;
/** The waiting lines are read whole, this many at a time. */
const LINES_READ = 1000;
const BASE_CURRENCY = "TRY";

/** What a line of the statement is in the program. */
type LineTarget =
  /** Written before the statement came: the two are said to be one. */
  | { readonly kind: "movement"; readonly movement: string }
  /** Money of a cari; for a document, that one is closed first. */
  | {
      readonly kind: "account";
      readonly account: string;
      readonly document: string | null;
    }
  /** Income or an expense. */
  | {
      readonly kind: "category";
      readonly category: string;
      readonly vatRate: number | null;
    }
  /** Money moved to or from another till or bank of the company. */
  | { readonly kind: "transfer"; readonly place: string };

/** What the desk offers for a line, in words, and whether it may be taken without a look. */
type LineOffer = {
  readonly line: string;
  readonly label: string;
  readonly isSure: boolean;
  readonly target: LineTarget;
};

const targetInput: z.ZodType<LineTarget> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("movement"), movement: IN.id }),
  z.object({
    kind: z.literal("account"),
    account: IN.id,
    document: IN.id.nullable().default(null),
  }),
  z.object({
    kind: z.literal("category"),
    category: IN.id,
    vatRate: z.number().int().min(0).max(10_000).nullable().default(null),
  }),
  z.object({ kind: z.literal("transfer"), place: IN.id }),
]);

const fileInput = z.object({
  account: IN.id,
  fileName: z.string().trim().min(1).max(260),
  rows: z
    .array(
      z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])).max(200)
    )
    .max(100_000),
  mapping: z.record(z.string(), z.number().int().min(0).nullable()),
  firstRow: z.number().int().min(1).default(2),
});

/** Money of the program that may be a line: its day and whose it was. */
type LineCandidate = {
  readonly id: string;
  readonly date: string;
  readonly words: string;
};

/** `reconciliation`: the bank's statement read from its file and matched with the program. */
const reconciliationModule = (
  world: BookkeepingWorld,
  {
    entryWithin,
    moneyWithin,
    openAccount,
    takeBackWithin,
  }: TreasuryFaces & BillingFaces
): OperationTable => {
  const { matching, operations, party, read, record, treasury } = world;

  const bankOf = (id: string): Account => {
    const account = treasury
      .listAccounts({ includeInactive: true })
      .find((each) => each.id === id);
    if (account === undefined || account.kind === "cash")
      return refuse("NOT_FOUND", "Banka bulunamadı.", { field: "account" });
    return account;
  };

  // --- Ekstre satırı ----------------------------------------------------------------------
  const lineRow = (line: StatementLine) => ({
    id: line.id,
    version: line.version,
    created_at: "",
    updated_at: "",
    deleted_at: null,
    account: line.accountId,
    date: line.date,
    description: line.description,
    counterparty: line.counterpartyName ?? "",
    amount: line.amount as number,
    currency: line.currency,
    state: line.status,
    ignore_reason: line.ignoreReason ?? "",
  });
  const readOnly = (): never =>
    refuse(
      "WRONG_STATUS",
      "Ekstre satırı değişmez; bankanın dosyasından gelir."
    );
  const lines: RecordService = {
    list: ({ filters, limit, offset, search }) => {
      const { from = null, to = null } = (filters["date"] ?? {}) as {
        from?: string | null;
        to?: string | null;
      };
      const [account = null] = (filters["account"] ?? []) as string[];
      const states = (filters["state"] ?? []) as StatementLineStatus[];
      const { rows, total } = matching.lines.list({
        accountId: account,
        statuses: states.length === 0 ? null : states,
        from,
        to,
        search,
        offset,
        limit,
      });
      return { rows: rows.map(lineRow), total };
    },
    get: (id) => lineRow(matching.lines.get(id)),
    save: readOnly,
    remove: readOnly,
  };

  // --- Adlar ------------------------------------------------------------------------------
  const pathsOf = (): ReadonlyMap<string, string> =>
    new Map(
      treasury
        .listCategories({ includeInactive: true })
        .map(({ id, path }) => [id as string, path])
    );
  const nameOfAccount = (
    id: string
  ): { readonly name: string; readonly currency: string } | undefined => {
    const owner = party.accounts.get(id as AccountId);
    const contact = owner && party.contacts.get(owner.contactId);
    return owner && contact
      ? { name: contact.name, currency: owner.currency }
      : undefined;
  };

  // --- Eşleştirme kuralı ------------------------------------------------------------------
  const ruleRow = (rule: MatchRuleRecord) => ({
    id: rule.id,
    version: rule.version,
    created_at: rule.createdAt,
    updated_at: rule.updatedAt,
    deleted_at: null,
    pattern: rule.pattern as string,
    account: rule.account ?? null,
    party: rule.party ?? null,
    category: rule.category ?? null,
    note: rule.note,
    target_name: rule.party
      ? (nameOfAccount(rule.party)?.name ?? "")
      : (pathsOf().get(rule.category as string) as string),
    account_name:
      rule.account === null || rule.account === undefined
        ? ""
        : bankOf(rule.account).name,
  });
  const rules: RecordService = {
    list: ({ limit, offset, search }) => {
      const wanted = uniqueKey(search);
      const rows = matching.rules
        .list()
        .filter(({ note, pattern }) =>
          uniqueKey(`${pattern as string} ${note}`).includes(wanted)
        );
      return {
        rows: rows.slice(offset, offset + limit).map(ruleRow),
        total: rows.length,
      };
    },
    get: (id) => ruleRow(matching.rules.get(id)),
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const given = (name: string): string | null =>
        (value(name) ?? null) as string | null;
      const rule = {
        pattern: given("pattern"),
        account: given("account"),
        party: given("party"),
        category: given("category"),
        note: given("note") ?? "",
      };
      if ((rule.party === null) === (rule.category === null))
        refuse("INVALID", "Ya bir cari ya da bir gelir gider türü seçin.", {
          field: "party",
        });
      return id === null
        ? matching.rules.save(rule).id
        : matching.rules.update(id, version as number, rule).id;
    },
    remove: ({ id, version }) => {
      matching.rules.remove(id, version);
    },
  };

  // --- Dosya ------------------------------------------------------------------------------
  /** The file's lines, those already kept, and what the user has to correct. */
  const readFile = ({
    account,
    fileName,
    firstRow,
    mapping,
    rows,
  }: z.output<typeof fileInput>) => {
    const { currency, id } = bankOf(account);
    const { issues, lines: read } = readStatement(
      rows,
      Object.fromEntries(
        STATEMENT_COLUMNS.map(({ key }) => [
          key,
          mapping[statementColumn(key)] ?? null,
        ])
      ),
      { currency, firstRow }
    );
    const statement: {
      readonly accountId: string;
      readonly currency: string;
      readonly fileName: string;
      readonly lines: readonly StatementLineInput[];
    } = { accountId: id, currency, fileName, lines: read };
    const known =
      read.length === 0 ? null : matching.statements.preview(statement);
    const report: RecordImportReport = {
      createCount: known?.added.length ?? 0,
      // Kept by an earlier file: left as they are.
      updateCount: known?.duplicates.length ?? 0,
      errorCount: issues.length + (read.length + issues.length === 0 ? 1 : 0),
      warningCount: 0,
      rows: [
        ...issues.map(({ field, message, row }) => ({
          row,
          action: "error" as const,
          id: null,
          issues: [{ field: statementColumn(field), message }],
          warnings: [],
        })),
        ...(read.length + issues.length === 0
          ? [
              {
                row: firstRow,
                action: "error" as const,
                id: null,
                issues: [
                  { field: "", message: "Dosyada hareket satırı bulunamadı." },
                ],
                warnings: [],
              },
            ]
          : []),
      ],
    };
    return { report, statement };
  };

  // --- Öneri ------------------------------------------------------------------------------
  /** The open debts a line of this currency may pay, signed as the line. */
  const debtsIn = (currency: string): readonly MatchTarget[] =>
    read
      .all<{
        id: string;
        account: string;
        amount: number;
        due_date: string;
        name: string;
        reference: string | null;
        e_number: string | null;
        tax_number: string | null;
      }>(
        `SELECT q.id, q.account, q.name, q.due_date, q.reference, doc.edocument_number AS e_number,
            c.tax_number,
            CASE q.direction WHEN 'receivable' THEN q.open_amount ELSE -q.open_amount END AS amount
          FROM (${DUE_SQL}) q
          JOIN party_account a ON a.id = q.account
          JOIN party_contact c ON c.id = a.contact_id
          LEFT JOIN commercialdocument_document doc
            ON q.source_type = '${DOCUMENT_SOURCE}' AND doc.id = q.source_id
          WHERE q.currency = ? AND q.kind IN ('invoice', 'opening', 'movement')`,
        currency
      )
      .map((debt) => ({
        id: debt.id,
        party: debt.account,
        amount: debt.amount as never,
        currency,
        date: debt.due_date,
        name: debt.name,
        keys: !debt.tax_number
          ? {}
          : {
              [debt.tax_number.length === 11 ? "tckn" : "vkn"]: debt.tax_number,
            },
        references: [debt.reference, debt.e_number].filter(
          (each): each is string => each !== null && each !== ""
        ),
      }));

  /** The money of this bank no line names, as much as the line, the nearest day first. */
  const moneyLike = (
    { accountId, date, remaining }: StatementLine,
    days: number
  ): readonly LineCandidate[] =>
    read
      .all<LineCandidate>(
        `SELECT m.id, m.date,
            COALESCE(m.party_name, m.description, m.number, '') AS words
          FROM treasury_movement m WHERE m.account_id = ? AND m.amount = ?
            AND m.date BETWEEN ? AND ? AND m.statement_line_id IS NULL
            AND m.deleted_at IS NULL AND m.reversed_by IS NULL AND m.reversal_of IS NULL
            AND m.kind <> 'opening'`,
        accountId,
        remaining,
        addDays(date, -days),
        addDays(date, days)
      )
      .sort(
        (one, other) =>
          Math.abs(daysBetween(one.date, date)) -
          Math.abs(daysBetween(other.date, date))
      );

  /** What the program already has of the waiting lines. */
  const writtenFor = (
    waiting: readonly StatementLine[]
  ): ReadonlyMap<string, LineOffer> => {
    const offers = new Map<string, LineOffer>();
    const taken = new Set<string>();
    const found = waiting.map((line) => ({
      line,
      movements: moneyLike(line, DAYS_APART),
    }));
    /** How many lines want each movement: one wanted twice is nobody's for sure. */
    const wanted = new Map<string, number>();
    for (const { movements } of found)
      for (const { id } of movements) wanted.set(id, (wanted.get(id) ?? 0) + 1);
    for (const { line, movements } of found) {
      const nearest = movements.find(({ id }) => !taken.has(id));
      if (nearest === undefined) continue;
      taken.add(nearest.id);
      offers.set(line.id, {
        line: line.id,
        label: `Programda var: ${nearest.words || "hareket"}`,
        isSure: movements.length === 1 && wanted.get(nearest.id) === 1,
        target: { kind: "movement", movement: nearest.id },
      });
    }
    return offers;
  };

  /** Every line of the bank that waits: whether an offer is sure is told by all of them. */
  const waitingOf = (accountId: string): readonly StatementLine[] => {
    const lines: StatementLine[] = [];
    for (;;) {
      const { rows, total } = matching.lines.list({
        accountId,
        statuses: ["waiting", "partial"],
        offset: lines.length,
        limit: LINES_READ,
      });
      lines.push(...rows);
      if (rows.length === 0 || lines.length >= total) return lines;
    }
  };

  const offersFor = (account: Account): readonly LineOffer[] => {
    const waiting = waitingOf(account.id);
    const written = writtenFor(waiting);
    const rest = waiting.filter(({ id }) => !written.has(id));
    const debts = rest.length === 0 ? [] : debtsIn(account.currency);
    const documents = new Map(
      debts.length === 0
        ? []
        : read
            .all<{ movement: string; id: string; number: string }>(
              `SELECT doc.movement_id AS movement, doc.id,
                  COALESCE(doc.external_ref, doc.number, '') AS number
                FROM commercialdocument_document doc
                JOIN party_open_item o ON o.movement_id = doc.movement_id
              UNION ALL
              SELECT pa.party_movement_id, doc.id, pa.description
                FROM party_open_item o JOIN billingschedule_accrual pa
                  ON pa.party_movement_id = o.movement_id AND pa.plan_id IS NOT NULL
                JOIN commercialdocument_document doc
                  ON pa.source_type = '${DOCUMENT_SOURCE}' AND doc.id = pa.source_id`
            )
            .map((document) => [document.movement, document] as const)
    );
    const categories = new Map(
      treasury.listCategories().map(({ id, path }) => [id as string, path])
    );
    const nameOf = (id: string): string | undefined => {
      const owner = nameOfAccount(id);
      return owner?.currency === account.currency ? owner.name : undefined;
    };
    const offerOf = ({
      category,
      isPartySure,
      isSure,
      lineId,
      kind,
      party: owner,
      parts,
    }: LineSuggestion): readonly LineOffer[] => {
      const path = categories.get(category ?? "");
      if (kind === "rule" && path !== undefined)
        return [
          {
            line: lineId,
            label: path,
            isSure,
            target: {
              kind: "category",
              category: category as string,
              vatRate: null,
            },
          },
        ];
      const name = owner === null ? undefined : nameOf(owner);
      if (kind === "none" || name === undefined) return [];
      const [part] = parts;
      const document =
        parts.length === 1 && part !== undefined
          ? documents.get(part.item)
          : undefined;
      return [
        {
          line: lineId,
          label: document === undefined ? name : `${name} · ${document.number}`,
          // Its money closes the oldest debt whichever it was for: knowing the cari is enough.
          isSure: isSure || isPartySure,
          target: {
            kind: "account",
            account: owner as string,
            document: document?.id ?? null,
          },
        },
      ];
    };
    return [
      ...written.values(),
      ...(rest.length === 0
        ? []
        : matching.lines
            .suggest(
              { lineIds: rest.map(({ id }) => id) },
              {
                targets: debts,
                options: { date: { minDays: -30, maxDays: 90 } },
              }
            )
            .flatMap(offerOf)),
    ];
  };

  // --- Eşleştirme -------------------------------------------------------------------------
  /** What the match teaches: whose the line was, or what it was for. */
  const taughtBy = (target: LineTarget): Partial<LineDecision> => {
    switch (target.kind) {
      case "movement": {
        const owner = treasury.getMovement(
          target.movement as MovementId
        ).partyAccountId;
        return owner === null ? { action: "movement" } : { party: owner };
      }
      case "account":
        return { party: target.account };
      case "category":
        return { category: target.category };
      case "transfer":
        return { action: "transfer" };
    }
  };
  /** Writes what the line is, and answers the movement that stands for it. */
  const write = (
    { accountId, date, description, remaining }: StatementLine,
    target: LineTarget,
    rate: number | null,
    accepted: readonly string[]
  ): MovementId => {
    const amount = Math.abs(remaining);
    const isIn = remaining > 0;
    const words = description.slice(0, 300);
    switch (target.kind) {
      case "movement": {
        const movement = treasury.getMovement(target.movement as MovementId);
        if (movement.accountId !== accountId || movement.amount !== remaining)
          refuse(
            "INVALID",
            "Hareketin tutarı ya da bankası ekstre satırıyla aynı değil.",
            { field: "target" }
          );
        return movement.id;
      }
      case "account":
        return moneyWithin({
          accept: HAPPENED,
          way: isIn ? "in" : "out",
          account: target.account,
          amount,
          date,
          method: "wire_transfer",
          place: accountId,
          rate,
          description: words,
          document: target.document,
        }).id as MovementId;
      case "category":
        return entryWithin({
          accept: HAPPENED,
          account: accountId,
          kind: isIn ? "income" : "expense",
          category: target.category,
          amount,
          date,
          vatRate: target.vatRate,
          rate,
          partyName: null,
          documentRef: null,
          description: words,
        }).id;
      case "transfer": {
        const other = openAccount(target.place);
        if (other.id === accountId)
          refuse("INVALID", "Başka bir kasa ya da banka seçin.", {
            field: "target",
          });
        if (other.currency !== bankOf(accountId).currency)
          refuse(
            "INVALID",
            "Döviz virmanını Virman ile yazın; ekstre satırı sonra kendiliğinden eşleşir.",
            { field: "target" }
          );
        const bank = accountId as TreasuryAccountId;
        const legs = treasury.transfer({
          // The statement knows of its own bank only: what the other one holds is asked about.
          accept: isIn ? accepted : HAPPENED,
          fromAccountId: isIn ? other.id : bank,
          toAccountId: isIn ? bank : other.id,
          amount: amount as never,
          date,
          description: words,
          ...(rate === null ? {} : { fromRate: rate as never }),
        });
        return (legs.find((leg) => leg.accountId === bank) as (typeof legs)[0])
          .id;
      }
    }
  };

  return {
    ...record(STATEMENT_LINE as never, lines),
    ...record(MATCH_RULE as never, rules),
    ...operationTable(operations, "reconciliation", {
      "reconciliation.file.preview": operation({
        input: fileInput,
        run: (input): RecordImportReport => readFile(input).report,
      }),
      "reconciliation.file.import": operation({
        input: fileInput,
        write: true,
        run: (input): RecordImportCommit | { batchId: string } => {
          const { report, statement } = readFile(input);
          if (report.errorCount > 0)
            refuse("INVALID", "Dosyada düzeltilecek satırlar var.");
          const { statement: kept } = matching.statements.add(statement);
          return { ok: true, batchId: kept?.id ?? "", report };
        },
      }),
      "reconciliation.file.undo": operation({
        input: z.object({ batchId: z.string().max(200) }),
        write: true,
        run: ({ batchId }): RecordImportUndo => {
          // A file whose every line was kept before wrote nothing.
          if (batchId === "") return { ok: true, done: 0, skipped: [] };
          const statement = matching.statements.get(batchId);
          matching.statements.remove(batchId, statement.version);
          return {
            ok: true,
            done: statement.lineCount - statement.duplicateCount,
            skipped: [],
          };
        },
      }),
      // What the bank says against what the program says, on the statement's last day.
      "reconciliation.state": operation({
        input: z.object({ account: IN.id }),
        run: ({ account }) => {
          const { id } = bankOf(account);
          const { counts } = matching.lines.list({ accountId: id, limit: 1 });
          const [last] = matching.statements.list({ accountId: id });
          const bank = last?.closingBalance ?? null;
          const books =
            last === undefined
              ? null
              : (read.one<{ balance: number }>(
                  `SELECT COALESCE(SUM(amount), 0) AS balance FROM treasury_movement
                    WHERE account_id = ? AND date <= ? AND deleted_at IS NULL`,
                  id,
                  last.periodTo
                )?.balance as number);
          return {
            counts,
            until: last?.periodTo ?? null,
            bank,
            books,
            difference: bank === null || books === null ? null : bank - books,
          };
        },
      }),
      "reconciliation.suggest": operation({
        input: z.object({ account: IN.id }),
        run: ({ account }) => offersFor(bankOf(account)),
      }),
      "reconciliation.candidates": operation({
        input: z.object({ line: IN.id }),
        run: ({ line }) => moneyLike(matching.lines.get(line), DAYS_ASKED),
      }),
      "reconciliation.match": operation({
        input: z.object({
          items: z
            .array(
              z.object({
                line: IN.id,
                target: targetInput,
                rate: z.number().int().positive().nullable().default(null),
                /** Offer the same for the lines that look like it. */
                keep: z.boolean().default(false),
              })
            )
            .min(1, "En az bir satır seçin."),
          accept: IN.accept,
        }),
        write: true,
        run: ({ accept, items }) => {
          const wanted = new Map(items.map((item) => [item.line, item]));
          const { lines: matched, unsavedRules } = matching.lines.match(
            items.map(({ keep, line, target }) => ({
              lineId: line,
              ...taughtBy(target),
              // A cari is learned by its name and IBAN; what the money was for, by a rule.
              saveAsRule: keep && target.kind === "category",
            })),
            {
              apply: (matches) => {
                for (const { line } of matches) {
                  const { rate, target } = wanted.get(
                    line.id
                  ) as (typeof items)[number];
                  if (line.currency !== BASE_CURRENCY && rate === null)
                    if (target.kind !== "movement")
                      refuse(
                        "INVALID",
                        `${line.currency} hesabında kur gerekir: 1 ${line.currency} kaç lira?`,
                        { field: "rate" }
                      );
                  treasury.setStatementLine(
                    write(line, target, rate, accept),
                    line.id
                  );
                }
              },
            }
          );
          return { matched: matched.length, unkept: unsavedRules.length };
        },
      }),
      "reconciliation.unmatch": operation({
        input: z.object({
          line: IN.id,
          /** Take the movement itself back too, not only its bond with the line. */
          takeBack: z.boolean().default(false),
        }),
        write: true,
        run: ({ line, takeBack }) => {
          matching.lines.unmatch(line, {
            apply: ({ id }) => {
              for (const movement of read.all<{ id: MovementId }>(
                `SELECT id FROM treasury_movement WHERE statement_line_id = ?
                  AND deleted_at IS NULL AND reversed_by IS NULL AND reversal_of IS NULL`,
                id
              )) {
                treasury.setStatementLine(movement.id, null);
                if (takeBack)
                  takeBackWithin(movement.id, { reason: "Eşleşme kaldırıldı" });
              }
            },
          });
          return {};
        },
      }),
      "reconciliation.ignore": operation({
        input: z.object({
          line: IN.id,
          version: IN.version,
          reason: z
            .string()
            .trim()
            .min(3, "Neden yok sayıldığını yazın.")
            .max(300),
        }),
        undo: "Ekstre satırı yok sayıldı",
        run: ({ line, reason, version }) => {
          matching.lines.ignore(line, version, reason);
          return {};
        },
      }),
      "reconciliation.restore": operation({
        input: z.object({ line: IN.id, version: IN.version }),
        undo: "Ekstre satırı geri alındı",
        run: ({ line, version }) => {
          matching.lines.restore(line, version);
          return {};
        },
      }),
    }),
  };
};

export type { LineCandidate, LineOffer, LineTarget };
export { reconciliationModule };
