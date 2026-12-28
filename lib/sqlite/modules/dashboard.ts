import { addDays } from "@handijitcom/date";
import { MONEY_KINDS } from "@handijitcom/engine-bookkeeping-and-finance";
import type { BarFigureId } from "@handijitcom/engine-bookkeeping-and-finance";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { reportOutput } from "@handijitcom/report/print";
import {
  createReportOperations,
  registerReportFunctions,
} from "@handijitcom/report/sqlite";

import { IN } from "../kit";
import { duePromises } from "../world";
import type { BookkeepingWorld } from "../world";
import { owedToOthers } from "./party";
import { dueTotals } from "./schedules";

/** `dashboard`: Raporlar, each report as a page, a printout and an Excel file. */
const dashboardModule = ({
  agingLimits,
  clock,
  db,
  item,
  operations,
  outputs,
  party,
  program,
  read,
  registry,
  tasks,
  treasury,
}: BookkeepingWorld): OperationTable => {
  registerReportFunctions(db.raw);
  const reports = createReportOperations({
    db: db.raw,
    definitions: () => program.reportsOf(agingLimits(), clock.today),
    groups: program.reportGroups,
    isModuleOn: program.isModuleOn,
    today: clock.today,
    now: clock.now,
  });
  outputs.register(reportOutput(reports));
  /** What the lira accounts of the kinds hold, those out of use left out as in their list. */
  const held = (kinds: readonly string[]): number =>
    treasury
      .listAccounts()
      .filter(
        ({ currency, isActive, kind }) =>
          isActive && currency === "TRY" && kinds.includes(kind)
      )
      .reduce((sum, { balance }) => sum + balance, 0);
  /** Each figure of the bottom bar, read as the list it opens is. */
  const figures: Readonly<Record<BarFigureId, () => number>> = {
    receivable: () =>
      party.ledger.receivables({ today: clock.today(), dueBy: "terms" }).amount,
    payable: () => owedToOthers(read),
    cash: () => held(["cash"]),
    bank: () => held(["bank"]),
    "due-today": () => dueTotals(read, clock.today()).receivable.today,
    overdue: () => dueTotals(read, clock.today()).receivable.overdue,
  };
  return operationTable(operations, "dashboard", {
    ...reports.operations,
    // The bottom bar: the program's figures by their ids, in lira.
    "dashboard.bar": operation({
      input: IN.noInput,
      run: () =>
        Object.fromEntries(program.bar.map(({ id }) => [id, figures[id]()])),
    }),
    // Bugün: what waits today, counted; the page opens each list by its own operation.
    "dashboard.today": operation({
      input: IN.noInput,
      run: () => {
        const today = clock.today();
        const has = program.isModuleOn;
        return {
          today,
          // Whoever owes, the latest first: as many as the tab of the debtors holds.
          debtors: has("party")
            ? party.ledger.debtors({
                today,
                dueBy: "terms",
                sort: "overdue",
                limit: 5,
              })
            : null,
          tasks: has("reminders")
            ? tasks.listTasks({ dueBefore: addDays(today, 1), limit: 10 })
            : { items: [], total: 0 },
          promises: has("reminders")
            ? tasks.listTasks({
                ...duePromises(today),
                limit: 1,
              }).total
            : 0,
          // What is to be collected and paid: late, today and in the next seven days, in lira.
          dues: has("schedules") ? dueTotals(read, today) : null,
          // What the tills, the banks and the POS hold together, in lira accounts.
          money: has("treasury")
            ? treasury
                .listAccounts()
                .filter(
                  ({ currency, kind }) =>
                    currency === "TRY" && MONEY_KINDS.includes(kind)
                )
                .reduce((sum, { balance }) => sum + balance, 0)
            : null,
          waiting: registry.waiting.flatMap((find) => find()),
          critical: has("catalog") ? item.belowCritical().length : 0,
        };
      },
    }),
  });
};

export { dashboardModule };
