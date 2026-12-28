import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { useLoad } from "@handijitcom/app-kit/program-react";
import type { AnyRecordDefinition } from "@handijitcom/app-kit/records";
import {
  Checkbox,
  Combobox,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  Select,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { useBooks } from "../kit";
import type { Page } from "../kit";
import { AccountField } from "./AccountField";
import type { AccountRow } from "./AccountField";

/** The days a list is narrowed to, either end left open. */
type Days = { readonly from?: string; readonly to?: string };
/** A list's filters as its channel reads them: chosen values, days, or yes. */
type Filters = Readonly<Record<string, readonly string[] | Days | true>>;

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
/** A record with too many rows for a list read whole; it has a field of its own. */
const ACCOUNT = "account";
const isDays = (value: Filters[string] | undefined): value is Days =>
  typeof value === "object" && !Array.isArray(value);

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
        .filter(({ id, kind }) => kind === "ref" && id !== ACCOUNT)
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
  // The chosen cari with its name; the filter itself holds only the id.
  const [picked, setPicked] = useState<AccountRow | null>(null);
  const accountId = (chosen[ACCOUNT] as readonly string[] | undefined)?.[0];
  const named = useLoad(
    async () =>
      accountId === undefined || picked?.id === accountId
        ? null
        : call<AccountRow>("party.account:get", accountId),
    [accountId]
  );
  const account =
    [picked, named.data].find((each) => each?.id === accountId) ?? null;
  const chooseDay = (id: string, end: keyof Days, day: string): void => {
    const value = chosen[id];
    const days = Object.fromEntries(
      Object.entries({ ...(isDays(value) ? value : {}), [end]: day }).filter(
        ([, typed]) => typed !== ""
      )
    ) as Days;
    const rest = without(chosen, id);
    setChosen(Object.keys(days).length === 0 ? rest : { ...rest, [id]: days });
  };
  const choose = (id: string, value: string | null): void => {
    const rest = without(chosen, id);
    setChosen(
      value === null || value === ALL ? rest : { ...rest, [id]: [value] }
    );
  };
  return (
    <WriteFormDialog
      isOpen
      isWrite={false}
      onClose={onClose}
      title="Süz"
      submitLabel="Uygula"
      onSubmit={() => onApply(chosen)}
      reads={[listed, named]}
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
        if (kind === "date-range") {
          const days = isDays(value) ? value : {};
          return (
            <FormGrid key={id}>
              {(["from", "to"] as const).map((end) => (
                <FormGridItem key={end} span={6}>
                  <Field
                    label={`${title}: ${end === "from" ? "ilk gün" : "son gün"}`}
                  >
                    {(control) => (
                      <DateField
                        {...control}
                        value={days[end] ?? ""}
                        onChange={(event) =>
                          chooseDay(id, end, event.target.value)
                        }
                      />
                    )}
                  </Field>
                </FormGridItem>
              ))}
            </FormGrid>
          );
        }
        if (id === ACCOUNT)
          return (
            <AccountField
              key={id}
              label={title}
              isOptional
              value={account}
              onChange={(next) => {
                setPicked(next);
                choose(id, next?.id ?? null);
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
        // A filter with nothing to choose from filters nothing.
        if (kind === "ref" && listed.data !== null && options.length === 0)
          return null;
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
    </WriteFormDialog>
  );
};

export type { Filters };
export { FilterDialog, isFiltering };
