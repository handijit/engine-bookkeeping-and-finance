import { ContentCard } from "@handijitcom/app-kit/react";
import type { TaskPage } from "@handijitcom/domain-reminder";
import { TaskPanel } from "@handijitcom/domain-reminder/react";
import type { TaskPanelApi } from "@handijitcom/domain-reminder/react";
import { useMemo } from "react";
import type { FC } from "react";

import { useBooks } from "../kit";

type TasksProps = {
  /** Only this cari's tasks; new ones are about it. */
  readonly account?: string;
  /** Only the payment promises whose day has come. */
  readonly isPromises?: boolean;
  readonly revision?: number;
  /** Opens the cari a task is about, in the company's whole list. */
  readonly onOpen?: (account: string) => void;
};

/** Görevler: the reminder package's task list over the engine's channels. */
const Tasks: FC<TasksProps> = ({
  account,
  isPromises = false,
  revision = 0,
  onOpen,
}) => {
  const { call } = useBooks();
  const api = useMemo<TaskPanelApi>(
    () => ({
      listTasks: (query) =>
        call<TaskPage>("reminders.task.list", {
          ...query,
          promises: isPromises,
        }),
      addTask: (input) => call("reminders.task.add", input),
      completeTask: (id, version, note) =>
        call("reminders.task.complete", { id, version, note }),
      cancelTask: (id, version, note) =>
        call("reminders.task.cancel", { id, version, note }),
      reopenTask: (id, version) =>
        call("reminders.task.reopen", { id, version }),
    }),
    [call, isPromises]
  );
  // One object while the cari is the same: the panel reads again when it changes.
  const target = useMemo(
    () =>
      account === undefined
        ? undefined
        : { type: "party.account", id: account },
    [account]
  );
  return (
    <ContentCard title="Görevler">
      <TaskPanel
        api={api}
        refreshKey={revision}
        {...(target === undefined ? {} : { target })}
        {...(onOpen === undefined
          ? {}
          : {
              onOpen: (task) => {
                if (task.target !== null) onOpen(task.target.id);
              },
            })}
      />
    </ContentCard>
  );
};

export { Tasks };
