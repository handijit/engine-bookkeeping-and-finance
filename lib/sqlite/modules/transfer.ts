import {
  isExported,
  isImported,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { transferOps } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { BookkeepingWorld } from "../world";

/** `transfer`: the records as one Excel file, and those a spreadsheet brings in. */
const transferModule = ({
  context,
  operations,
  ops,
  program,
}: BookkeepingWorld): OperationTable =>
  transferOps(operations, {
    exports: program.records.filter(isExported),
    imports: program.records.filter(isImported),
    ops,
    journal: context.journal,
    term: program.term,
  });

export { transferModule };
