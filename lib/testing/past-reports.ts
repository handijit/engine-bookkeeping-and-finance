import type { TestWorld } from "./world";

/** The engine's lists of how things stand today; the days they are asked of only narrow them. */
const STATE_REPORTS: readonly string[] = [
  "cheques.dishonoured",
  "cheques.portfolio",
  "party.promises",
  "reconciliation.unmatched",
  "schedules.dues",
];

type Definition = {
  readonly filters?: readonly { readonly key: string; readonly type: string }[];
};

/**
 * Every report of a period as it says the days through `to`, by its id. What is written on a later
 * day never changes them: a program's test reads them before and after. A report counts by itself;
 * one of how things stand today is left out by name, the program's own in `states`.
 */
const pastReports = (
  { call }: Pick<TestWorld, "call">,
  to: string,
  states: readonly string[] = []
): Readonly<Record<string, readonly unknown[]>> => {
  const left = [...STATE_REPORTS, ...states];
  const said: Record<string, readonly unknown[]> = {};
  const groups = call<
    readonly { readonly reports: readonly { readonly id: string }[] }[]
  >("dashboard.report.list", {});
  for (const { id } of groups.flatMap(({ reports }) => reports)) {
    const { definition } = call<{ readonly definition: Definition }>(
      "dashboard.report.get",
      { id }
    );
    const period = definition.filters?.find(({ type }) => type === "dateRange");
    if (period === undefined || left.includes(id)) continue;
    const request = {
      grouping: null,
      limit: 500,
      filters: { [period.key]: { from: "2000-01-01", to } },
    };
    said[id] = call<{ readonly rows: readonly { readonly values: unknown }[] }>(
      "dashboard.report.page",
      { id, request }
    ).rows.map(({ values }) => values);
  }
  return said;
};

export { pastReports };
