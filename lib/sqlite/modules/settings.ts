import { ALL_DOMAINS } from "@handijitcom/access";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { IN, refuse } from "../kit";
import type { BookkeepingWorld } from "../world";

/** `settings`: the period lock; nothing dated in a locked period is added, changed or removed. */
const settingsModule = ({
  clock,
  operations,
  periods,
}: BookkeepingWorld): OperationTable =>
  operationTable(operations, "settings", {
    "settings.period.list": operation({
      input: IN.noInput,
      run: () => periods.list(),
    }),
    "settings.period.lock": operation({
      input: z.object({
        through: IN.day,
        reason: IN.note,
        version: IN.version.optional(),
      }),
      undo: "Dönem kilidi",
      run: ({ reason, through, version }) => {
        if (through > clock.today())
          refuse("INVALID", "Gelecek bir gün kilitlenemez.", {
            field: "through",
          });
        return periods.lock({
          domain: ALL_DOMAINS,
          through,
          reason,
          ...(version === undefined ? {} : { version }),
        });
      },
    }),
    "settings.period.unlock": operation({
      input: z.object({ version: IN.version }),
      undo: "Dönem kilidi açıldı",
      run: ({ version }) => {
        periods.unlock(ALL_DOMAINS, version);
        return {};
      },
    }),
  });

export { settingsModule };
