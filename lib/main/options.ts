import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import { createAttachmentExtension } from "@handijitcom/domain-attachment/electron";
import type { BookkeepingProgramDefinition } from "@handijitcom/engine-bookkeeping-and-finance";
import {
  ATTACHMENTS_CHANNEL,
  BOOKKEEPING_CHANNELS,
  OUTPUT_NAMES,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { app, nativeImage, shell } from "electron";

type BookkeepingProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "outputs">> &
  Pick<ProgramOptions, "extension">;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, the nightly work, the files kept beside a
 * cari and the outputs' names.
 */
const bookkeepingProgramOptions = (
  program: BookkeepingProgramDefinition
): BookkeepingProgramOptions => ({
  ...engineProgramOptions({
    channels: BOOKKEEPING_CHANNELS,
    mainWrites: [ATTACHMENTS_CHANNEL],
    jobs: [
      {
        channel: "party.promise.scan",
        label: "Ödeme sözlerinin denetimi",
        schedule: { kind: "daily", at: "00:10" },
        module: "party",
      },
      {
        channel: "billing.unbilled.scan",
        label: "Faturası kesilmemiş irsaliyelerin denetimi",
        schedule: { kind: "daily", at: "00:15" },
        module: "billing",
      },
      {
        channel: "schedules.recurring.run",
        label: "Tekrarlayan kayıtların yazılması",
        schedule: { kind: "daily", at: "00:20" },
        module: "schedules",
      },
    ],
    modules: program.modules,
  }),
  ...(program.isModuleOn("attachments")
    ? {
        extension: createAttachmentExtension({
          channel: ATTACHMENTS_CHANNEL,
          electron: { app, nativeImage, shell },
        }) as unknown as NonNullable<ProgramOptions["extension"]>,
      }
    : {}),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { BookkeepingProgramOptions };
export { bookkeepingProgramOptions };
