import type { RecordDefinition } from "@handijitcom/engine-kit";

import {
  ACCOUNT,
  CASH_CATEGORY,
  CASH_MOVEMENT,
  CHEQUE,
  CONTACT_GROUP,
  DOCUMENT,
  DUE,
  LETTER,
  MATCH_RULE,
  MONEY_ACCOUNT,
  MOVEMENT,
  PERSON,
  PRODUCT,
  PRODUCT_GROUP,
  PROMISE,
  QUICK_TEXT,
  RECURRING,
  SERIES,
  STATEMENT_LINE,
  TAG,
  WAREHOUSE,
} from "./records/index";

/** The records engine-kit keeps itself (their tables come from the definition). */
const RECORDS: readonly RecordDefinition[] = Object.freeze([]);

/** The records a domain package or the engine's own service keeps (`serviceRecordOps`). */
const SERVICE_RECORDS = Object.freeze([
  CONTACT_GROUP,
  TAG,
  ACCOUNT,
  PERSON,
  MOVEMENT,
  PROMISE,
  LETTER,
  QUICK_TEXT,
  MONEY_ACCOUNT,
  CASH_CATEGORY,
  CASH_MOVEMENT,
  PRODUCT_GROUP,
  WAREHOUSE,
  PRODUCT,
  DOCUMENT,
  SERIES,
  DUE,
  RECURRING,
  CHEQUE,
  STATEMENT_LINE,
  MATCH_RULE,
]) as unknown as readonly RecordDefinition[];

/** Every record, in the order the export and the import list them. */
const ALL_RECORDS: readonly RecordDefinition[] = Object.freeze([
  ...RECORDS,
  ...SERVICE_RECORDS,
]);

/** Whether a record goes into the Excel export; one that declares no columns stays out. */
const isExported = (record: Pick<RecordDefinition, "export">): boolean =>
  record.export !== undefined;

/** Whether a spreadsheet can bring the record in. */
const isImported = (record: Pick<RecordDefinition, "import">): boolean =>
  record.import !== undefined;

export { ALL_RECORDS, isExported, isImported, RECORDS, SERVICE_RECORDS };
