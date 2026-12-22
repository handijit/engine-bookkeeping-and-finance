import type { DataHost } from "@handijitcom/data/node";
import type { BookkeepingProgramDefinition } from "@handijitcom/engine-bookkeeping-and-finance";
import { RECORDS } from "@handijitcom/engine-bookkeeping-and-finance";
import { createEngineDataHost } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { BOOKKEEPING_MIGRATION_CHAIN } from "./chain";
import { coreModule } from "./modules/core";
import { dashboardModule } from "./modules/dashboard";
import { sampleModule } from "./modules/sample";
import { shellModule } from "./modules/shell";
import { transferModule } from "./modules/transfer";
import { ENGINE } from "./schema";
import { createWorld } from "./world";
import type { BookkeepingWorld } from "./world";

type BookkeepingDataHostOptions = {
  readonly program: BookkeepingProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()` of `@handijitcom/print/node`). */
  readonly stylesheet: string;
  /** The sector's data part: its `paket_` tables, its operations and its sample. */
  readonly sector?: {
    readonly modules?: readonly EngineModule[];
    readonly operations?: (world: BookkeepingWorld) => OperationTable;
    readonly sample?: SampleScript;
  };
  /** The clock in milliseconds; default `Date.now()`. */
  readonly now?: () => number;
};

const NO_SAMPLE: SampleScript = () => undefined;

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
    ...(now === undefined ? {} : { now }),
    ...(sector.modules === undefined
      ? {}
      : { sector: { modules: sector.modules } }),
    operations: (engine) => {
      const world = createWorld(engine, { program, stylesheet });
      const operations = {
        ...coreModule(world),
        ...shellModule(world, { sources: [], hasRecords: () => false }),
        ...dashboardModule(world),
        ...transferModule(world),
        ...sampleModule(world, sector.sample ?? NO_SAMPLE),
        ...sector.operations?.(world),
      };
      world.outputs.install();
      return operations;
    },
  });

export type { BookkeepingDataHostOptions };
export { createBookkeepingDataHost };
