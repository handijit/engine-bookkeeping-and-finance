import { createPeriodLockGuard } from "@handijitcom/access/sqlite";
import type { DataHost } from "@handijitcom/data/node";
import type { BookkeepingProgramDefinition } from "@handijitcom/engine-bookkeeping-and-finance";
import { RECORDS } from "@handijitcom/engine-bookkeeping-and-finance";
import { EngineError } from "@handijitcom/engine-kit";
import type { EngineErrorCode, Refusal } from "@handijitcom/engine-kit";
import { createEngineDataHost } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
  SampleCall,
  SamplePart,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { isDraftNaming } from "./card-names";
import { BOOKKEEPING_MIGRATION_CHAIN } from "./chain";
import { accountingExportModule } from "./modules/accounting-export";
import { attachmentsModule } from "./modules/attachments";
import {
  billingModule,
  createBillingFaces,
  ensureSeries,
} from "./modules/billing";
import type { BillingFaces } from "./modules/billing";
import { catalogModule, createCatalogFaces } from "./modules/catalog";
import type { CatalogFaces } from "./modules/catalog";
import { chequesModule } from "./modules/cheques";
import { coreModule } from "./modules/core";
import { dashboardModule } from "./modules/dashboard";
import {
  createPartyFaces,
  createStatementReader,
  partyModule,
} from "./modules/party";
import type { PartyFaces } from "./modules/party";
import { reconciliationModule } from "./modules/reconciliation";
import { remindersModule } from "./modules/reminders";
import { sampleModule } from "./modules/sample";
import { schedulesModule } from "./modules/schedules";
import { settingsModule } from "./modules/settings";
import { shellModule } from "./modules/shell";
import { transferModule } from "./modules/transfer";
import { createTreasuryFaces, treasuryModule } from "./modules/treasury";
import type { TreasuryFaces } from "./modules/treasury";
import { registerOutputs } from "./outputs";
import type { OutputFaces } from "./outputs";
import { ENGINE } from "./schema";
import { createWorld } from "./world";
import type { BookkeepingWorld } from "./world";

/** The day columns a locked period closes, by table. */
const LOCKED_TABLES = {
  party_movement: "date",
  stock_movement: "date",
  treasury_movement: ["date", "value_date"],
  treasury_cheque_event: "date",
  commercialdocument_document: "date",
} as const;

type BookkeepingDataHostOptions = {
  readonly program: BookkeepingProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()` of `@handijitcom/print/node`). */
  readonly stylesheet: string;
  /**
   * The sector's data part: its `paket_` tables, its operations (with the faces it calls inside
   * its own transaction) and its sample.
   */
  readonly sector?: {
    readonly modules?: readonly EngineModule[];
    readonly operations?: (
      world: BookkeepingWorld,
      within: PartyFaces &
        CatalogFaces &
        TreasuryFaces &
        BillingFaces &
        OutputFaces & {
          /**
           * An operation of the engine inside the sector's own transaction: its value, its
           * refusal thrown, so that the whole of the sector's operation is refused with it.
           */
          readonly call: SampleCall;
        }
    ) => OperationTable;
    readonly sample?: SampleScript;
    /**
     * The sector's rows a record is whole with, by the column naming it: a sample invoice the
     * company took money of stays with its sale, and the sale with its guarantors.
     */
    readonly sampleParts?: readonly SamplePart[];
    /**
     * What a new file of the program begins with (its income and expense categories), written once
     * through the engine's operations before the first screen. What the user then changes or
     * deletes stays so: the file itself keeps that it was done.
     */
    readonly setup?: (call: SampleCall) => void;
  };
  /** The clock in milliseconds; default `Date.now()`. */
  readonly now?: () => number;
};

/** The setting that says the file has the program's first lists. */
const SETUP_MARK = "shell.setup";

/** The operations as the data process itself calls them: the value, or the refusal thrown. */
const callerOf =
  (world: BookkeepingWorld, operations: () => OperationTable): SampleCall =>
  <T>(channel: string, input?: unknown): T => {
    const run = operations()[channel];
    if (run === undefined)
      throw new TypeError(`The engine has no operation ${channel}`);
    const answer = world.inside(() => run(input)) as Partial<Refusal> & {
      readonly value?: unknown;
    };
    if (answer?.ok === false)
      throw new EngineError(
        String(answer.message),
        answer.code as EngineErrorCode,
        { fields: answer.fields, details: answer.details }
      );
    return (
      typeof answer === "object" && answer !== null && "value" in answer
        ? answer.value
        : answer
    ) as T;
  };

/** Writes the program's first lists into a file that never had them, whole or not at all. */
const installLists = (
  { context, settings, undo }: BookkeepingWorld,
  call: SampleCall,
  setup: (call: SampleCall) => void
): void => {
  if (settings.entry(SETUP_MARK).version !== null) return;
  context.transaction(() => {
    setup(<T>(channel: string, input?: unknown): T => {
      try {
        return call<T>(channel, input);
      } catch (error) {
        throw new Error(`${channel}: ${(error as Error).message}`, {
          cause: error,
        });
      }
    });
    settings.save(SETUP_MARK, true);
  });
  // Nobody did these: "Geri al" never offers them.
  undo.clear();
};

/** The data process's host of a program on the engine, over `data.sqlite`. */
const createBookkeepingDataHost = ({
  program,
  stylesheet,
  sector = {},
  now,
}: BookkeepingDataHostOptions): DataHost =>
  createEngineDataHost({
    engine: ENGINE,
    databaseFile: "data.sqlite",
    modules: BOOKKEEPING_MIGRATION_CHAIN,
    records: RECORDS,
    isModuleOn: program.isModuleOn,
    text: program.text,
    // Before every write of the file, the undo's among them: a locked period stays as it is.
    beforeWrite: (db) => {
      const refuseLocked = createPeriodLockGuard(db, { tables: LOCKED_TABLES });
      return (event) => {
        if (!isDraftNaming(event)) refuseLocked(event);
      };
    },
    ...(now === undefined ? {} : { now }),
    ...(sector.modules === undefined
      ? {}
      : { sector: { modules: sector.modules } }),
    operations: (engine) => {
      const world = createWorld(engine, { program, stylesheet });
      const money = createTreasuryFaces(world);
      const faces = {
        ...createPartyFaces(world),
        ...createCatalogFaces(world),
        ...money,
        ...createBillingFaces(world, money),
      };
      const statementOf = createStatementReader(world);
      const printed = registerOutputs(world, statementOf);
      const operations: Record<string, OperationTable[string]> = {
        ...coreModule(world),
        ...settingsModule(world),
        ...remindersModule(world),
        ...attachmentsModule(world),
        ...partyModule(world, { ...faces, statementOf }),
        ...catalogModule(world, faces),
        ...treasuryModule(world, faces),
        ...billingModule(world, faces),
        ...schedulesModule(world, faces),
        ...chequesModule(world, faces),
        ...reconciliationModule(world, faces),
        ...accountingExportModule(world),
        ...shellModule(world, {
          sources: world.registry.sources,
          hasRecords: () =>
            world.read.one(
              `SELECT 1 FROM party_contact WHERE deleted_at IS NULL
                UNION ALL SELECT 1 FROM product_product WHERE deleted_at IS NULL LIMIT 1`
            ) !== undefined,
        }),
        ...dashboardModule(world),
        ...transferModule(world),
        ...sampleModule(world, sector),
      };
      const call = callerOf(world, () => operations);
      Object.assign(
        operations,
        sector.operations?.(world, { ...faces, ...printed, call })
      );
      world.outputs.install();
      if (program.isModuleOn("catalog")) world.warehouse();
      if (program.isModuleOn("billing")) ensureSeries(world);
      if (sector.setup !== undefined) installLists(world, call, sector.setup);
      return operations;
    },
  });

export type { BookkeepingDataHostOptions };
export { createBookkeepingDataHost };
