import type { ProgramBar } from "@handijitcom/app-kit/program-react";
import type {
  BarFigure,
  BarFigureId,
  BookkeepingProgramDefinition,
} from "@handijitcom/engine-bookkeeping-and-finance";

import type { Route } from "./routes";

/** What each figure of the bottom bar opens: the figure, in lira, is that list's own total. */
const FIGURES: Readonly<
  Record<BarFigureId, { readonly open: Route; readonly isWarning?: boolean }>
> = {
  receivable: { open: { view: "accounts", tab: "debtors" } },
  payable: { open: { view: "accounts", tab: "creditors" } },
  cash: { open: { view: "treasury", tab: "accounts", kind: "cash" } },
  bank: { open: { view: "treasury", tab: "accounts", kind: "bank" } },
  "due-today": { open: { view: "dues", tab: "today", side: "receivable" } },
  overdue: {
    open: { view: "dues", tab: "overdue", side: "receivable" },
    isWarning: true,
  },
};

/** The figures as the program's data process reads them; money in kuruş. */
const readBar: ProgramBar<Route>["read"] = (run) => run("dashboard.bar", {});

/** The bottom bar of a program: its own figures, in its order and words. */
const barOf = ({
  bar,
}: Pick<BookkeepingProgramDefinition, "bar">): ProgramBar<Route> => ({
  items: bar.map(({ id, label }: BarFigure) => ({
    id,
    label,
    kind: "money" as const,
    ...FIGURES[id],
  })),
  read: readBar,
});

export { barOf };
