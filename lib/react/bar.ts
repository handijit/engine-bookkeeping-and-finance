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
  cash: { open: { view: "treasury", kind: "cash" } },
  bank: { open: { view: "treasury", kind: "bank" } },
  "due-today": { open: { view: "dues", tab: "today", side: "receivable" } },
  overdue: {
    open: { view: "dues", tab: "overdue", side: "receivable" },
    isWarning: true,
  },
};

/** What `ProgramFrame` asks the figures with. */
type Run = <Result>(channel: string, input?: unknown) => Promise<Result>;

/** The figures as the program's data process reads them; money in kuruş. */
const readBar = (run: Run): Promise<Readonly<Record<string, number | null>>> =>
  run("dashboard.bar");

/** One figure: its name, whether it counts or is money, and the list it opens. */
type BarItem = {
  readonly id: string;
  readonly label: string;
  readonly kind: "count" | "money";
  readonly open: Route;
  /** Above none it waits for someone. */
  readonly isWarning?: boolean;
};

type Bar = {
  readonly items: readonly BarItem[];
  readonly read: typeof readBar;
};

/** The bottom bar of a program: its own figures, in its order and words. */
const barOf = ({ bar }: Pick<BookkeepingProgramDefinition, "bar">): Bar => ({
  items: bar.map(({ id, label }: BarFigure) => ({
    id,
    label,
    kind: "money" as const,
    ...FIGURES[id],
  })),
  read: readBar,
});

export { barOf };
