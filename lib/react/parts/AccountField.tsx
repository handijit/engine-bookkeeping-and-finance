import { useLoad } from "@handijitcom/app-kit/program-react";
import { Combobox, Field } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { balanceText, useBooks, useSettled } from "../kit";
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
};

type AccountFieldProps = {
  readonly label: string;
  readonly value: AccountRow | null;
  readonly onChange: (account: AccountRow | null) => void;
  readonly error?: string | undefined;
  /** An account the field does not offer (the one a duplicate is merged into). */
  readonly except?: string;
};

const SHOWN = 20;

/** Picks a cari by name, phone or tax number out of any number of them. */
const AccountField: FC<AccountFieldProps> = ({
  label,
  value,
  onChange,
  error,
  except,
}) => {
  const { call } = useBooks();
  const [search, setSearch] = useState("");
  const settled = useSettled(search);
  const found = useLoad(
    () =>
      call<Page<AccountRow>>("party.account:list", {
        ...(settled.trim() === "" ? {} : { search: settled }),
        limit: SHOWN,
      }),
    [settled]
  );
  const rows = (found.data?.rows ?? []).filter(({ id }) => id !== except);
  const all =
    value === null || rows.some(({ id }) => id === value.id)
      ? rows
      : [value, ...rows];
  return (
    <Field label={label} isRequired {...(error === undefined ? {} : { error })}>
      {(field) => (
        <Combobox
          {...field}
          label={label}
          value={value?.id ?? null}
          onChange={(id) =>
            onChange(all.find((account) => account.id === id) ?? null)
          }
          onSearch={setSearch}
          isLoading={found.isLoading}
          options={all.map((account) => ({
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
          }))}
          labels={{
            placeholder: "Seçin",
            searchPlaceholder: "Ad, telefon ya da vergi no",
            emptyMessage: "Bu aramayla kayıt yok.",
          }}
        />
      )}
    </Field>
  );
};

export type { AccountRow };
export { AccountField };
