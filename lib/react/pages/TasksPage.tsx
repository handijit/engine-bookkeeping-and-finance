import { Page, useNavigation } from "@handijitcom/app-kit/react";
import { Button, UIVariant } from "@handijitcom/ui";
import type { FC } from "react";

import { Tasks } from "../parts/Tasks";
import type { Route } from "../routes";

type TasksPageProps = {
  /** From Bugün: only the payment promises whose day has come. */
  readonly only?: "promises";
};

/** Görevler: every task of the company, a payment promise's day among them. */
const TasksPage: FC<TasksPageProps> = ({ only }) => {
  const navigation = useNavigation<Route>();
  const isPromises = only === "promises";
  return (
    <Page
      title="Görevler"
      subtitle={
        isPromises
          ? "Yalnız günü gelen ödeme sözleri"
          : "Yapılacak işler ve günü gelen ödeme sözleri"
      }
      {...(isPromises
        ? {
            actions: (
              <Button
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() => navigation.replace({ view: "tasks" })}
              >
                Bütün görevler
              </Button>
            ),
          }
        : {})}
      layout="scroll"
      testId="tasks"
    >
      <Tasks
        isPromises={isPromises}
        onOpen={(id) => navigation.navigate({ view: "account", id })}
      />
    </Page>
  );
};

export { TasksPage };
