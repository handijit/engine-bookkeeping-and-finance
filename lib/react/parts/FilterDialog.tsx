import { useLoad } from "@handijitcom/app-kit/program-react";
import type { AnyRecordDefinition } from "@handijitcom/app-kit/records";
import { Checkbox, Combobox, Field, FormDialog, Select } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { useBooks } from "../kit";
import type { Page } from "../kit";

/** A list's filters as its channel reads them: chosen values, or yes. */
type Filters = Readonly<Record<string, readonly string[] | true>>;

const isFiltering = (filters: Filters): boolean =>
  Object.keys(filters).length > 0;

type FilterDialogProps = {
  readonly definition: AnyRecordDefinition;
  /** The filters offered, by id, in order; the others are the list's tabs. */
  readonly only: readonly string[];
  readonly values: Filters;
  readonly onClose: () => void;
  readonly onApply: (values: Filters) => void;
};

type Option = { readonly value: string; readonly label: string };
const ALL = "";

/** The chosen filters without one of them. */
const without = (filters: Filters, id: string): Filters =>
  Object.fromEntries(Object.entries(filters).filter(([key]) => key !== id));

/** Süz: the list's filters out of its record's definition, one choice each. */
const FilterDialog: FC<FilterDialogProps> = ({
  definition,
  only,
  values,
  onClose,
  onApply,
}) => {
  const { call, recordOf, term } = useBooks();
  const [chosen, setChosen] = useState<Filters>(values);
  const filters = only.flatMap((id) => {
    const filter = definition.list?.filters?.find((each) => each.id === id);
    return filter === undefined ? [] : [filter];
  });
  const fieldOf = (id: string) => definition.fields[id];
  const said = (label: string | { readonly term: string }): string =>
    typeof label === "string" ? label : term(label.term);
  // The records a filter chooses from (groups, tags): few enough to be read whole.
  const listed = useLoad(async () => {
    const entries = await Promise.all(
      filters
        .filter(({ kind }) => kind === "ref")
        .map(async (filter) => {
          const field = fieldOf(filter.field);
          const record =
            field !== undefined && "record" in field
              ? recordOf(field.record)
              : undefined;
          if (record === undefined) return [filter.id, []] as const;
          const { rows } = await call<Page<{ id: string; name: string }>>(
            `${record.channel}:list`,
            { limit: 200 }
          );
          return [
            filter.id,
            rows.map(({ id, name }): Option => ({ value: id, label: name })),
          ] as const;
        })
    );
    return Object.fromEntries(entries) as Record<string, readonly Option[]>;
  }, [only.join()]);
  const choose = (id: string, value: string | null): void => {
    const rest = without(chosen, id);
    setChosen(
      value === null || value === ALL ? rest : { ...rest, [id]: [value] }
    );
  };
  return (
    <FormDialog
      isOpen
      onClose={onClose}
      title="Süz"
      submitLabel="Uygula"
      onSubmit={() => onApply(chosen)}
    >
      {filters.map(({ id, kind, label, field: name }) => {
        const title = said(label);
        const value = chosen[id];
        const one = Array.isArray(value) ? (value[0] as string) : null;
        if (kind === "boolean")
          return (
            <Checkbox
              key={id}
              label={title}
              checked={value === true}
              onChange={(event) => {
                const rest = without(chosen, id);
                setChosen(
                  event.target.checked ? { ...rest, [id]: true } : rest
                );
              }}
            />
          );
        const field = fieldOf(name);
        const options: readonly Option[] =
          kind === "ref"
            ? (listed.data?.[id] ?? [])
            : field !== undefined && "options" in field
              ? (
                  field.options as readonly {
                    value: string;
                    label: string | { term: string };
                  }[]
                ).map((option) => ({
                  value: option.value,
                  label: said(option.label),
                }))
              : [];
        return (
          <Field key={id} label={title}>
            {(control) =>
              kind === "ref" ? (
                <Combobox
                  {...control}
                  label={title}
                  isClearable
                  value={one}
                  onChange={(next) => choose(id, next)}
                  options={[...options]}
                  labels={{
                    placeholder: "Tümü",
                    searchPlaceholder: "Ara",
                    emptyMessage: "Kayıt yok.",
                    clearLabel: "Temizle",
                  }}
                />
              ) : (
                <Select
                  {...control}
                  label={title}
                  value={one ?? ALL}
                  onChange={(next) => choose(id, next)}
                  options={[{ value: ALL, label: "Tümü" }, ...options]}
                />
              )
            }
          </Field>
        );
      })}
    </FormDialog>
  );
};

export type { Filters };
export { FilterDialog, isFiltering };
