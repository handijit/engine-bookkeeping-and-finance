import type { BarFigureId } from "@handijitcom/engine-bookkeeping-and-finance";

import type { Route } from "./routes";

/** The list each figure of the bottom bar opens; the figure is that list's own total. */
const BAR_ROUTES: Readonly<Record<BarFigureId, Route>> = {
  receivable: { view: "accounts", tab: "debtors" },
  payable: { view: "accounts", tab: "creditors" },
  cash: { view: "treasury", kind: "cash" },
  bank: { view: "treasury", kind: "bank" },
  "due-today": { view: "dues", tab: "today", side: "receivable" },
  overdue: { view: "dues", tab: "overdue", side: "receivable" },
};

export { BAR_ROUTES };
