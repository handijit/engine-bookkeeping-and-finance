import { ContentCard, Page, useNavigation } from "@handijitcom/app-kit/react";
import type { FC } from "react";

import { Tasks } from "../parts/NotesTab";
import type { Route } from "../routes";

/** Görevler: every task of the company, a payment promise's day among them. */
const TasksPage: FC = () => {
  const navigation = useNavigation<Route>();
  return (
    <Page
      title="Görevler"
      subtitle="Yapılacak işler ve günü gelen ödeme sözleri"
      layout="scroll"
      testId="tasks"
    >
      <ContentCard>
        <Tasks onOpen={(id) => navigation.navigate({ view: "account", id })} />
      </ContentCard>
    </Page>
  );
};

export { TasksPage };
