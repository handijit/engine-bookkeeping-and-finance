import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { BookkeepingProgramDefinition } from "@handijitcom/engine-bookkeeping-and-finance";
import {
  OUTPUT_NAMES,
  BOOKKEEPING_CHANNELS,
} from "@handijitcom/engine-bookkeeping-and-finance";

type BookkeepingProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "outputs">>;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, and the outputs' names.
 */
const bookkeepingProgramOptions = (
  program: BookkeepingProgramDefinition
): BookkeepingProgramOptions => ({
  ...engineProgramOptions({
    channels: BOOKKEEPING_CHANNELS,
    modules: program.modules,
  }),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { BookkeepingProgramOptions };
export { bookkeepingProgramOptions };
