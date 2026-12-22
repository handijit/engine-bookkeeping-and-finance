import { attachmentOps } from "@handijitcom/domain-attachment";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { BookkeepingWorld } from "../world";

/**
 * `attachments`: the records of the files kept beside a cari. Main's attachment service keeps the
 * files and asks for these over its own channel (`ATTACHMENT_RECORDS_CHANNEL`).
 */
const attachmentsModule = ({
  attachments,
  program,
}: BookkeepingWorld): OperationTable =>
  program.isModuleOn("attachments")
    ? (attachmentOps(attachments) as OperationTable)
    : {};

export { attachmentsModule };
