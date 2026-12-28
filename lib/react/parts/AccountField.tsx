import { useLoad } from "@handijitcom/app-kit/program-react";
import { Combobox, Field } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { balanceText, useBooks } from "../kit";
import type { Page } from "../kit";

/** A cari as the lists and the pickers read it. */
type AccountRow = {
  readonly id: string;
  readonly version: number;
  readonly code: string;
  readonly name: string;
  readonly kind: string;
  readonly phone: string | null;
  readonly currency: string;
  readonly balance: number;
  readonly overdue: number;
  readonly last_movement: string | null;
  readonly is_over_limit: boolean;
  readonly credit_limit: number | null;
  /** What was last bought or sold. */
  readonly last_work: string;
  readonly group_name: string | null;
};

type AccountFieldProps = {
  readonly label: string;
  readonly value: AccountRow | null;
  readonly onChange: (account: AccountRow | null) => void;
  readonly error?: string | undefined;
  /** An account the field does not offer (the one a duplicate is merged into). */
  readonly except?: string;
  /** Opens a new card's dialog, offered under what was found, with the name that was looked for. */
  readonly onNew?: (name: string) => void;
  /** Left empty it says "Tümü" (a filter), or `placeholder` where it is a question. */
  readonly isOptional?: boolean;
  readonly placeholder?: string;
};

/** The choice that opens a new card; no cari's id. */
const NEW = "new";

const SHOWN = 20;

/** Picks a cari by name, phone or tax number out of any number of them. */
const AccountField: FC<AccountFieldProps> = ({
  label,
  value,
  onChange,
  error,
  except,
  onNew,
  isOptional = false,
  placeholder,
}) => {
  const { call, lower } = useBooks();
  const [search, setSearch] = useState("");
  // The box itself waits for the typing to pause; a second wait would pass an old answer as new.
  const asked = search.trim();
  const found = useLoad(
    () =>
      call<Page<AccountRow>>("party.account:list", {
        ...(asked === "" ? {} : { search: asked }),
        limit: SHOWN,
      }),
    [asked]
  );
  const rows = (found.data?.rows ?? []).filter(({ id }) => id !== except);
  const all =
    value === null || rows.some(({ id }) => id === value.id)
      ? rows
      : [value, ...rows];
  return (
    <Field
      label={label}
      isRequired={!isOptional}
      {...(error === undefined ? {} : { error })}
    >
      {(field) => (
        <Combobox
          {...field}
          label={label}
          value={value?.id ?? null}
          isClearable={isOptional}
          onChange={(id) => {
            if (id === NEW) onNew?.(/\p{L}/u.test(asked) ? asked : "");
            else onChange(all.find((account) => account.id === id) ?? null);
          }}
          onSearch={setSearch}
          isLoading={found.isLoading}
          options={[
            ...all.map((account) => ({
              value: account.id,
              label: account.name,
              description: [
                account.phone,
                account.balance === 0
                  ? null
                  : balanceText(account.balance, account.currency),
              ]
                .filter(Boolean)
                .join(" · "),
            })),
            ...(onNew === undefined
              ? []
              : [{ value: NEW, label: `Yeni ${lower("account")} ekle` }]),
          ]}
          labels={{
            placeholder: placeholder ?? (isOptional ? "Tümü" : "Seçin"),
            searchPlaceholder: "Ad, telefon ya da vergi no",
            emptyMessage: "Bu aramayla kayıt yok.",
            clearLabel: "Temizle",
          }}
        />
      )}
    </Field>
  );
};

export type { AccountRow };
export { AccountField };
