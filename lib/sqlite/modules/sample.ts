import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { BOOKKEEPING_MIGRATION_CHAIN } from "../chain";
import type { BookkeepingWorld } from "../world";

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  {
    clock,
    data,
    operations,
    ops,
    party,
    stock,
    treasury,
    undo,
  }: BookkeepingWorld,
  script: SampleScript
): OperationTable =>
  sampleOps(operations, {
    data,
    script,
    ops,
    registry: moduleTables(BOOKKEEPING_MIGRATION_CHAIN),
    clock,
    undo,
    // The sums kept beside the ledgers are built again from the lines that stay.
    afterClear: () => {
      party.ledger.rebuildBalances();
      stock.rebuild();
      treasury.rebuildBalances();
    },
  });

export { sampleModule };
