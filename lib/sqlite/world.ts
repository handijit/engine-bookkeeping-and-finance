import { companyVatRate } from "@handijitcom/app-kit";
import { createAccessStore } from "@handijitcom/access/sqlite";
import type { AccessStore } from "@handijitcom/access/sqlite";
import { definePermissions } from "@handijitcom/access";
import {
  createSequences,
  createStore,
  readCompany,
} from "@handijitcom/data/sqlite";
import type { DataContext, Sequences, Store } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import type { OutputItem, Outputs } from "@handijitcom/doc-template/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import { createAttachmentStore } from "@handijitcom/domain-attachment/sqlite";
import type { AttachmentStore } from "@handijitcom/domain-attachment/sqlite";
import { BILLING_SCHEDULE_MOVEMENT_KINDS } from "@handijitcom/domain-billing-schedule";
import type {
  BillingScheduleService,
  RecurringTaskHandler,
} from "@handijitcom/domain-billing-schedule/sqlite";
import { createBillingScheduleService } from "@handijitcom/domain-billing-schedule/sqlite";
import {
  createCommercialDocumentService,
  createSalesInvoices,
} from "@handijitcom/domain-commercial-document/sqlite";
import type {
  CommercialDocumentService,
  SalesInvoices,
} from "@handijitcom/domain-commercial-document/sqlite";
import type {
  Account,
  AccountId,
  Contact,
  RiskCheck,
  StatementSource,
} from "@handijitcom/domain-party";
import {
  contactRecordService,
  createPartyStore,
} from "@handijitcom/domain-party/sqlite";
import type {
  ContactRecordService,
  PartyStore,
} from "@handijitcom/domain-party/sqlite";
import type { ProductService } from "@handijitcom/domain-product/sqlite";
import { createProductService } from "@handijitcom/domain-product/sqlite";
import { createTaskService } from "@handijitcom/domain-reminder";
import type { TaskService } from "@handijitcom/domain-reminder";
import {
  createFollowupService,
  createSqliteReminderStore,
} from "@handijitcom/domain-reminder/sqlite";
import type { MovementId, WarehouseId } from "@handijitcom/domain-stock";
import {
  createStockService,
  stockItem,
} from "@handijitcom/domain-stock/sqlite";
import type { StockItem, StockService } from "@handijitcom/domain-stock/sqlite";
import { TREASURY_RECORD_TYPES } from "@handijitcom/domain-treasury";
import { createTreasuryService } from "@handijitcom/domain-treasury/sqlite";
import type { TreasuryService } from "@handijitcom/domain-treasury/sqlite";
import { createMatchingService } from "@handijitcom/matching/sqlite";
import type { MatchingService } from "@handijitcom/matching";
import type { Kurus, Pct2, Rate6 } from "@handijitcom/decimal";
import type {
  BookkeepingProgramDefinition,
  StockLineSource,
} from "@handijitcom/engine-bookkeeping-and-finance";
import {
  ACCOUNT_CURRENCIES,
  overLimit,
  SETTING,
  unpaidPapers,
  TREASURY_WORDS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import {
  BANK_ACCOUNTS_SETTING,
  serviceRecordOps,
} from "@handijitcom/engine-kit";
import type { RecordDefinition, RecordService } from "@handijitcom/engine-kit";
import {
  companyLetterhead,
  createCompanyClock,
  createSettingStore,
  flagClause,
} from "@handijitcom/engine-kit/sqlite";
import type {
  CompanyClock,
  EngineWorld,
  OperationTable,
  OperationWorld,
  SearchSource,
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";

import type { Drawn } from "./form";
import { DOCUMENT_ITEM, documentItems, moveDocumentStock } from "./goods";
import { createReader, refuse } from "./kit";
import type { Reader } from "./kit";
import {
  ACCOUNT_TARGET,
  cardOf,
  followCard,
  FOLLOWING_TABLES,
  PROMISE_TASK,
} from "./card-names";
import { BOOKKEEPING_TABLE, SETTING_TABLE } from "./schema";
import type { BookkeepingTableName } from "./schema";

/** A stored row as a module reads it. */
type StoredRow = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
};

/** What a world is made with. */
type WorldOptions = {
  readonly program: BookkeepingProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()`). */
  readonly stylesheet: string;
};

/** Something of a sector's that waits on Bugün. */
type WaitingItem = {
  readonly id: string;
  readonly title: string;
  readonly meta: string;
  /** What it is about in money, in kuruş. */
  readonly amount?: number;
  readonly tone: "danger" | "info" | "warning";
  readonly status: string;
  /** The sector's screen it opens. */
  readonly open: { readonly screen: string; readonly id?: string };
};

/** What the modules tell each other, by name; a module that is off is simply not there. */
type Registry = {
  /** How a movement's source is named in the statement, by its type. */
  readonly statementSources: Map<string, StatementSource>;
  /** What a recurring record writes on its day, by the record's kind. */
  readonly recurringHandlers: Record<string, RecurringTaskHandler>;
  /** What is drawn on a form of its own instead of a template, by output. */
  readonly drawings: Map<string, (item: OutputItem) => Drawn | null>;
  /** What Ctrl+K finds. */
  readonly sources: SearchSource[];
  /** The record services other records name (a reference's text in an export). */
  readonly services: Map<string, RecordService>;
  /**
   * What else goes with a person's card when a duplicate of it is merged. Moved with a record
   * store, which journals it, it goes back by itself when the merge is taken back.
   */
  readonly contactMoves: ((from: string, to: string) => void)[];
  /**
   * Where a sector's own records name a person's card, in the words of the refusal ("kefalet"),
   * or null. A card named there is neither removed nor taken back with the file that brought it.
   */
  readonly contactUses: ((contact: string) => string | null)[];
  /** The scans that open tasks for cards by themselves: run for the two a taken back merge parts. */
  readonly scans: ((cards: readonly string[]) => unknown)[];
  /** What a sector has waiting on Bugün, asked for each time the page is drawn. */
  readonly waiting: (() => readonly WaitingItem[])[];
  /**
   * Whether a sector keeps a sale of its own that stands without this invoice. Cancelling it takes
   * back the invoice alone: the plan, what was paid and the goods stay with the sale, which is
   * invoiced again (`reissueWithin`) or taken back itself (`cancelSaleWithin`).
   */
  readonly standingSales: ((invoice: string) => boolean)[];
  /**
   * What a sector undoes with a collection or a payment that is taken back, asked before the cari's
   * open debts are closed anew: the plan an early payment had shortened. `movement` is the till's.
   */
  readonly takenBack: ((movement: string) => void)[];
};

/** One open file's services (`createWorld`). */
type BookkeepingWorld = EngineWorld & {
  readonly program: BookkeepingProgramDefinition;
  readonly stylesheet: string;
  /** The context of every write: a day in a locked period is refused before it is written. */
  readonly data: DataContext;
  readonly operations: OperationWorld;
  /** Runs the engine's operations as parts of the caller's: none is a step of "Geri al" itself. */
  readonly inside: <T>(work: () => T) => T;
  readonly clock: CompanyClock;
  readonly settings: SettingStore;
  readonly outputs: Outputs;
  readonly read: Reader;
  readonly registry: Registry;
  readonly sequences: Sequences;
  readonly periods: AccessStore["periods"];
  readonly party: PartyStore;
  readonly contacts: ContactRecordService;
  readonly product: ProductService;
  readonly stock: StockService;
  readonly item: StockItem<StockLineSource>;
  readonly documents: CommercialDocumentService;
  /** The sales invoices and their returns: their series, e-documents and what was given back. */
  readonly invoices: SalesInvoices;
  readonly treasury: TreasuryService;
  readonly matching: MatchingService;
  readonly billingSchedule: BillingScheduleService;
  readonly tasks: TaskService;
  readonly attachments: AttachmentStore;
  /** The store of one of the engine's own tables. */
  readonly store: <R extends StoredRow = StoredRow>(
    table: BookkeepingTableName
  ) => Store<R>;
  /** The operations of a record a service keeps. */
  readonly record: (
    definition: RecordDefinition<never>,
    service: RecordService
  ) => OperationTable;
  /**
   * A cari against its risk limit, with `amount` more owed: the one calculation every screen,
   * report and warning goes by (`risk-sql.ts`).
   */
  /** The rate of a line whose card and group have none, as Ayarlar › Firma says it now. */
  readonly vatRate: () => Pct2;
  readonly riskOf: (account: string, amount?: number) => RiskCheck;
  /** Matches an account's open money with its open debts. */
  readonly settle: (account: string) => void;
  /** The company's main warehouse, made at the first start. */
  readonly warehouse: () => WarehouseId;
  /** The aging columns' upper day limits. */
  readonly agingLimits: () => readonly number[];
};

/** The one open task a dispatch without its invoice has. */
const UNBILLED_TASK = "billing.unbilled";

/** The stock written by hand, which alone is taken back from the product's page. */
const HAND_STOCK = "bookkeeping.stock-movement";
/** A product's first quantity and a count, by the source their movements name. */
const OPENING_STOCK = "bookkeeping.stock-opening";
const COUNT_STOCK = "bookkeeping.stock-count";

/** What a movement of the stock is of, as the product's page names it. */
const STOCK_LINE_SOURCES: Readonly<Record<string, string>> = {
  [HAND_STOCK]: "Elle girilen",
  [OPENING_STOCK]: "Açılış",
  [COUNT_STOCK]: "Sayım",
};

const HAND_WRITTEN = Object.keys(STOCK_LINE_SOURCES);

const marksOf = (rows: readonly unknown[]): string =>
  rows.map(() => "?").join(", ");

/** What is settled against a statement's lines: the live money movements that name one. */
const SETTLED_LINES = `SELECT statement_line_id AS line_id, amount FROM treasury_movement
  WHERE statement_line_id IS NOT NULL AND deleted_at IS NULL
    AND reversed_by IS NULL AND reversal_of IS NULL`;

/** The papers an account may stand on without a line in its ledger: its name must stay readable there. */
const ACCOUNT_PAPERS = [
  { name: "belge", table: "commercialdocument_document" },
  { name: "tekrarlayan kayıt", table: "billingschedule_recurring_task" },
  {
    name: "mutabakat mektubu",
    table: BOOKKEEPING_TABLE.reconciliation_letter.name,
  },
] as const;

/** The payment promises whose day has come, as the tasks are asked for. */
const duePromises = (
  today: string
): { readonly kind: string; readonly dueBefore: string } => ({
  kind: PROMISE_TASK,
  dueBefore: addDays(today, 1),
});

const TASK_KINDS = [PROMISE_TASK, UNBILLED_TASK].map((id) => ({
  id,
  singleOpen: true,
}));

/** A till this far off its count is asked about: 1.000 of its own currency. */
const LARGE_DIFFERENCE = 100_000 as Kurus;

/**
 * One open file's services, made once and handed to every module: engine-kit's world, the
 * company's clock, the settings, the outputs and the domain services the modules share.
 */
const createWorld = (
  engine: EngineWorld,
  { program, stylesheet }: WorldOptions
): BookkeepingWorld => {
  const { context, serviceImports, undo } = engine;
  const { data, transaction } = context;
  let nested = 0;
  // An operation run inside a sector's is a part of it: "Geri al" never offers the part alone.
  const track: OperationWorld["track"] = (label, work) =>
    nested > 0 ? transaction(work) : undo.track(label, work);
  const inside: BookkeepingWorld["inside"] = (work) => {
    nested += 1;
    try {
      return work();
    } finally {
      nested -= 1;
    }
  };
  const operations: OperationWorld = {
    isModuleOn: program.isModuleOn,
    track,
    transaction,
  };
  const clock = createCompanyClock(data);
  const read = createReader(context.db);
  const registry: Registry = {
    statementSources: new Map(),
    recurringHandlers: {},
    drawings: new Map(),
    sources: [],
    services: new Map(),
    contactMoves: [],
    contactUses: [],
    scans: [],
    waiting: [],
    standingSales: [],
    takenBack: [],
  };
  const settings = createSettingStore(data, {
    table: SETTING_TABLE,
    defaults: { [BANK_ACCOUNTS_SETTING]: [], ...program.settingDefaults },
  });
  const vatRate = (): Pct2 => companyVatRate(settings) as Pct2;
  const store = <R extends StoredRow = StoredRow>(
    table: BookkeepingTableName
  ): Store<R> => createStore<R>(data, BOOKKEEPING_TABLE[table]);

  const followups = createFollowupService({
    context: data,
    triggers: [],
    taskKinds: TASK_KINDS,
  });
  const letters = store("reconciliation_letter");
  const moveLetters = (from: string, to: string): void => {
    for (const letter of letters.list({
      where: "account_id = ?",
      params: [from],
    }))
      letters.update(letter.id, letter.version, { account_id: to });
  };
  const attachments = createAttachmentStore(data);
  /** What names a card by its type and id, in every module that keeps such a name. */
  const moveSubject = (type: string, from: string, to: string): void => {
    attachments.moveSubject(type, from, to);
    followups.moveSubject(type, from, to);
    product.moveSubject(type, from, to);
    stock.moveSubject(type, from, to);
    matching.moveSubject(type, from, to);
  };
  // Every bond of a card goes with it when a duplicate is merged. The services below are made
  // over the party's ledger, so the hooks read them when they run.
  const treasury = createTreasuryService(data, {
    ledger: () => party.ledger,
    texts: TREASURY_WORDS,
    ask: {
      overDebt: true,
      largeDifference: LARGE_DIFFERENCE,
      futureDate: true,
    },
  });
  const party = createPartyStore(data, {
    // An early payment discount is a line of the schedules in the cari's ledger.
    kinds: BILLING_SCHEDULE_MOVEMENT_KINDS,
    cash: treasury.cashBridge,
    tables: FOLLOWING_TABLES,
    onContactMerge: (from, to) => {
      followCard(data, from, {
        from: cardOf(data.db, from),
        to: cardOf(data.db, to),
      });
      moveSubject("party.contact", from, to);
      for (const move of registry.contactMoves) move(from, to);
    },
    onContactUnmerge: (back, kept) => {
      for (const scan of registry.scans) scan([back, kept]);
    },
    onAccountMerge: (from, to) => {
      documents.movePartyAccount(from, to);
      treasury.movePartyAccount(from as never, to as never);
      billingSchedule.movePartyAccount(from as never, to as never);
      moveSubject(ACCOUNT_TARGET, from, to);
      moveLetters(from, to);
    },
  });
  // "Devir kuru" of the save that is running: an opening in a foreign currency is valued by it.
  const opening: { rate: Rate6 | null } = { rate: null };
  const cards = contactRecordService(party, {
    context: data,
    today: clock.today,
    keyedBy: "account",
    accounts: "all",
    currencies: ACCOUNT_CURRENCIES,
    kinds: {
      customer: { kind: "customer" },
      supplier: { kind: "supplier" },
      both: { kind: "both" },
      employee: { kind: "employee" },
    },
    dueBy: "terms",
    extension: {
      from: "",
      select: `${overLimit("a.id")} AS is_over_risk`,
      read: (row) => ({ is_over_limit: row["is_over_risk"] === 1 }),
      filters: {
        "over-limit": (value) => flagClause(overLimit("a.id"), value),
      },
      // Asked by "Sil" and by the "Geri al" of a file alike, of each account read by its index.
      remove: ({ accountId, contactId }) => {
        const paper = ACCOUNT_PAPERS.find(
          ({ table }) =>
            read.one(
              `SELECT 1 FROM ${table} WHERE account_id = ? AND deleted_at IS NULL LIMIT 1`,
              accountId
            ) !== undefined
        );
        // A person's other account still holds their card.
        const isLast = party.accounts.forContact(contactId).length === 1;
        const used =
          paper?.name ??
          (isLast
            ? registry.contactUses
                .map((nameOf) => nameOf(contactId))
                .find((name) => name !== null)
            : undefined);
        if (used !== undefined)
          refuse(
            "BLOCKED",
            `Cari silinemez: ${used} içinde geçiyor; pasif yapın.`
          );
      },
    },
    rateOf: () => opening.rate,
  });
  const riskOf = (account: string, amount = 0): RiskCheck => {
    const [{ papers } = { papers: 0 }] = read.all<{ papers: Kurus }>(
      `SELECT ${unpaidPapers("a.id", "a.currency")} AS papers FROM party_account a WHERE a.id = ?`,
      account
    );
    return party.ledger.checkRisk(account as AccountId, {
      amount: amount as Kurus,
      chequeRisk: papers as Kurus,
    });
  };
  const contacts: ContactRecordService = {
    ...cards,
    save: ({ values, ...save }, previous) => {
      const { opening_rate: rate = null, ...card } = values;
      opening.rate = rate as Rate6 | null;
      const contact = save.id === null ? null : contactOf(save.id).id;
      const before = contact === null ? null : cardOf(data.db, contact);
      const saved = cards.save({ ...save, values: card }, previous);
      if (contact !== null && before !== null)
        // The program's own: a card made one with this one still comes back after it.
        party.contacts.derived(() => {
          followCard(data, contact, {
            from: before,
            to: cardOf(data.db, contact),
          });
        });
      return saved;
    },
  };
  const matching = createMatchingService(data, {
    accountType: TREASURY_RECORD_TYPES.account,
    partyType: ACCOUNT_TARGET,
    categoryType: TREASURY_RECORD_TYPES.category,
    settledSql: SETTLED_LINES,
  });
  const billingSchedule = createBillingScheduleService(data, {
    ledger: party.ledger as never,
    recurringHandlers: registry.recurringHandlers,
  });
  /** Whom an account is of: an account has its card as long as it lives. */
  const contactOf = (account: string): Contact =>
    party.contacts.get(
      (party.accounts.get(account as AccountId) as Account).contactId
    ) as Contact;
  // An invoice writes its own debt (engine document section 3.5): its number, day and goods too.
  const documents = createCommercialDocumentService(data, {
    ledger: party.ledger,
    partyOf: (account) => {
      const card = contactOf(account);
      return { ...card, phone: card.phoneE164 };
    },
    items: {
      [DOCUMENT_ITEM]: documentItems({
        read,
        vatOf: (card, use) => product.vat.resolve(card, use),
      }),
    },
    onEvent: (event) => {
      // The goods of a sale that stands stay with who bought them.
      if (
        event.type === "commercialdocument.cancelled" &&
        registry.standingSales.some((stands) => stands(event.document.id))
      )
        return;
      moveDocumentStock({ data, stock, warehouse }, event);
    },
  });
  const invoices = createSalesInvoices(documents, {
    contactOf,
    company: () => readCompany(data),
    eInvoice: true,
    customer: {
      name: program.term("account"),
      of: program.term("account.gen").toLocaleLowerCase("tr-TR"),
    },
  });

  const stock = createStockService(data, { negativeStock: () => "allow" });
  const product = createProductService(data, {
    companyRate: vatRate,
    onEvent: (event) => {
      stock.onProductEvent(event);
      if (
        event.type === "product.product.removing" &&
        read.one(
          // A draft that was removed leaves its lines: only a document that is there names a card.
          `SELECT 1 FROM commercialdocument_line l JOIN commercialdocument_document d ON d.id = l.document_id
            WHERE l.item_type = ? AND l.deleted_at IS NULL AND d.deleted_at IS NULL
              AND l.item_id IN (${marksOf(event.variantIds)}) LIMIT 1`,
          DOCUMENT_ITEM,
          ...event.variantIds
        ) !== undefined
      )
        event.refuse(
          "Ürün silinemez: belge içinde geçiyor. Etkin işaretini kaldırın."
        );
    },
  });
  const warehouse = (): WarehouseId =>
    read.one<{ id: WarehouseId }>(
      `SELECT id FROM stock_warehouse WHERE kind <> 'virtual' AND deleted_at IS NULL
        ORDER BY created_at, id LIMIT 1`
    )?.id ??
    stock.warehouses.save({
      id: null,
      code: "MERKEZ",
      name: "Merkez depo",
      kind: "warehouse",
    });

  const item = stockItem(data, product, stock, {
    warehouse,
    documentOf: (movements) =>
      new Map(
        read
          .all<{ id: MovementId; type: string; closed: number }>(
            // A line taken back and the line that took it back are both closed.
            `SELECT m.id, m.source_type AS type, (m.reverses_id IS NOT NULL OR EXISTS (
                SELECT 1 FROM stock_movement r WHERE r.reverses_id = m.id)) AS closed
              FROM stock_movement m WHERE m.id IN (${marksOf(movements)})
                AND m.source_type IN (${marksOf(HAND_WRITTEN)})`,
            ...movements.map(({ movementId }) => movementId),
            ...HAND_WRITTEN
          )
          .map(({ closed, id, type }) => [
            id,
            {
              label: STOCK_LINE_SOURCES[type] as string,
              movement: id,
              canReverse: type === HAND_STOCK && closed === 0,
            },
          ])
      ),
  });

  return {
    ...engine,
    program,
    stylesheet,
    data,
    operations,
    inside,
    clock,
    read,
    registry,
    settings,
    store,
    sequences: createSequences(data),
    periods: createAccessStore(data, {
      permissions: definePermissions([]),
    }).periods,
    party,
    contacts,
    product,
    stock,
    item,
    documents,
    invoices,
    treasury,
    matching,
    billingSchedule,
    tasks: createTaskService({
      store: createSqliteReminderStore({ context: data }),
      taskKinds: TASK_KINDS,
      now: clock.now,
    }),
    attachments,
    outputs: createOutputs({
      data,
      store: createDocTemplateStore(data),
      company: () => companyLetterhead(data, settings),
      stylesheet,
      whole: (item) => registry.drawings.get(item.output)?.(item) ?? null,
    }),
    record: (definition, service) => {
      registry.services.set(definition.id, service);
      return serviceRecordOps(definition, service, {
        track,
        transaction,
        batches: serviceImports,
        isModuleOn: program.isModuleOn,
        text: program.text,
        refs: (name) => registry.services.get(name),
      });
    },
    vatRate,
    riskOf,
    settle: (account) => {
      party.ledger.settle(account as AccountId);
    },
    warehouse,
    agingLimits: () => settings.read(SETTING.agingLimits) as readonly number[],
  };
};

export type {
  BookkeepingWorld,
  Registry,
  StoredRow,
  WaitingItem,
  WorldOptions,
};
export {
  ACCOUNT_TARGET,
  COUNT_STOCK,
  createWorld,
  HAND_STOCK,
  OPENING_STOCK,
  duePromises,
  UNBILLED_TASK,
};
