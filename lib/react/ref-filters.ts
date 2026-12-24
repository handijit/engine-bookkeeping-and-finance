import type { RefFilters } from "@handijitcom/app-kit/records";
import type { RecordDefinition } from "@handijitcom/engine-kit";

/**
 * A till that is closed, goods no longer sold: what is out of use is offered in no form and no
 * cell. A record that has a filter of its own for them (`active`) is asked by it, wherever another
 * record, the sector's included, names it; one already written keeps its name.
 */
const refFiltersOf = (
  records: readonly RecordDefinition[]
): Readonly<Record<string, RefFilters>> => {
  const retiring = new Set(
    records
      .filter(({ list }) => list.filters?.some(({ id }) => id === "active"))
      .map(({ id }) => id)
  );
  return Object.fromEntries(
    records.map(({ fields, id }) => [
      id,
      Object.fromEntries(
        Object.entries(fields)
          .filter(
            ([, field]) => field.kind === "ref" && retiring.has(field.record)
          )
          .map(([name]) => [name, { active: true }])
      ),
    ])
  );
};

export { refFiltersOf };
