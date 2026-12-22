import type { TaskId } from "@handijitcom/domain-reminder";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { IN } from "../kit";
import { duePromises } from "../world";
import type { BookkeepingWorld } from "../world";

const target = z.object({ type: z.string().min(1).max(80), id: IN.id });
const change = z.object({
  id: IN.id,
  version: IN.version,
  note: IN.note,
});

/** `reminders`: the tasks (yapılacak), on their own or about a cari. */
const remindersModule = ({
  clock,
  operations,
  tasks,
}: BookkeepingWorld): OperationTable =>
  operationTable(operations, "reminders", {
    "reminders.task.list": operation({
      input: z.object({
        status: z.enum(["open", "done", "cancelled", "all"]).default("open"),
        target: target.optional(),
        dueBefore: IN.day.optional(),
        // Only the payment promises whose day has come.
        promises: z.boolean().default(false),
        search: z.string().max(200).optional(),
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(200).default(50),
      }),
      run: ({ dueBefore, promises, search, target: about, ...query }) =>
        tasks.listTasks({
          ...query,
          ...(promises ? duePromises(clock.today()) : {}),
          ...(about === undefined ? {} : { target: about }),
          ...(dueBefore === undefined ? {} : { dueBefore }),
          ...(search === undefined ? {} : { search }),
        }),
    }),
    "reminders.task.add": operation({
      input: z.object({
        title: z.string().trim().min(1, "Yapılacak işi yazın.").max(200),
        description: z.string().trim().max(2_000).default(""),
        dueDate: IN.day.nullable().default(null),
        target: target.nullable().default(null),
      }),
      undo: "Yeni görev",
      run: (input) => tasks.addTask(input),
    }),
    "reminders.task.complete": operation({
      input: change,
      undo: "Görev yapıldı",
      run: ({ id, note, version }) =>
        tasks.completeTask(id as TaskId, version, note),
    }),
    "reminders.task.cancel": operation({
      input: change,
      undo: "Görev iptal edildi",
      run: ({ id, note, version }) =>
        tasks.cancelTask(id as TaskId, version, note),
    }),
    "reminders.task.reopen": operation({
      input: change.omit({ note: true }),
      undo: "Görev yeniden açıldı",
      run: ({ id, version }) => tasks.reopenTask(id as TaskId, version),
    }),
  });

export { remindersModule };
