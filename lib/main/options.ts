import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import { backupAttachments } from "@handijitcom/domain-attachment/node";
import type { BookkeepingProgramDefinition } from "@handijitcom/engine-bookkeeping-and-finance";
import {
  BOOKKEEPING_CHANNELS,
  OUTPUT_NAMES,
} from "@handijitcom/engine-bookkeeping-and-finance";

import { ATTACHMENTS_WRITE, attachmentsExtension } from "./attachments";

type BookkeepingProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "outputs">> &
  Pick<ProgramOptions, "backupAttachments" | "extension">;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, the nightly look at the payment promises, the files kept beside a
 * cari (in the backup too) and the outputs' names.
 */
const bookkeepingProgramOptions = (
  program: BookkeepingProgramDefinition
): BookkeepingProgramOptions => ({
  ...engineProgramOptions({
    channels: BOOKKEEPING_CHANNELS,
    mainWrites: [ATTACHMENTS_WRITE],
    jobs: [
      {
        channel: "party.promise.scan",
        label: "Ödeme sözlerinin denetimi",
        schedule: { kind: "daily", at: "00:10" },
        module: "party",
      },
    ],
    modules: program.modules,
  }),
  ...(program.isModuleOn("attachments")
    ? {
        extension: attachmentsExtension,
        backupAttachments: (folder: string) =>
          backupAttachments({ directory: folder }),
      }
    : {}),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { BookkeepingProgramOptions };
export { bookkeepingProgramOptions };
