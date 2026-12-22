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
    attachments,
    clock,
    data,
    operations,
    ops,
    party,
    product,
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
    // The sums and the search words kept beside the records are built again from what stays.
    afterClear: () => {
      party.ledger.rebuildBalances();
      stock.rebuild();
      treasury.rebuildBalances();
      product.search.rebuild();
      attachments.rebuildTextIndex();
    },
  });

export { sampleModule };
