import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { ProgramRecordDialogProps } from "@handijitcom/app-kit/program-react";
import { DuplicateNotice, useNavigation } from "@handijitcom/app-kit/react";
import { CURRENCY_OPTIONS } from "@handijitcom/engine-bookkeeping-and-finance";
import { formatPhone, Input, Select } from "@handijitcom/ui";
import { useState } from "react";
import type { BookkeepingProgramDefinition } from "@handijitcom/engine-bookkeeping-and-finance";
import type { FC } from "react";

import { useBooks, useSettled } from "../kit";
import type { Route } from "../routes";

/** What a card's dialogs edit: a form has at most seven fields (TASARIM section 4). */
const CARD_FIELDS = {
  card: ["name", "kind", "phone", "email", "tax_number"],
  invoice: [
    "tax_profile",
    "tax_office",
    "address",
    "district",
    "city",
    "e_invoice",
  ],
  terms: ["credit_limit", "due_rule", "due_value", "contact_group", "status"],
  opening: ["opening_balance", "opening_payable", "opening_rate"],
} as const;

/** What a new card asks: who it is, and what was owed before the program. */
const NEW_FIELDS = ["name", "kind", "phone", "tax_number", "currency"] as const;

/** The fields a program asks: one that keeps customers alone never asks what an account is. */
const asked = (
  { accounts }: Pick<BookkeepingProgramDefinition, "accounts">,
  fields: readonly string[]
): readonly string[] =>
  accounts === "customers"
    ? fields.filter(
        (field) => field !== "kind" && !field.startsWith("opening_payable")
      )
    : fields;

type Duplicate = {
  readonly id: string;
  readonly name: string;
  readonly phone: string;
  readonly reasons: readonly string[];
};

const REASONS: Readonly<Record<string, string>> = {
  name: "adı benziyor",
  phone: "telefonu aynı",
  taxNumber: "vergi numarası aynı",
  email: "e-postası aynı",
};

type Watched = { name: string; phone: string; tax_number: string };
const NOTHING: Watched = { name: "", phone: "", tax_number: "" };

/** The cards that look like the one being written, each opened with a click. */
const LikeIt: FC<{ readonly typed: Watched; readonly onOpen: () => void }> = ({
  typed,
  onOpen,
}) => {
  const { call } = useBooks();
  const navigation = useNavigation<Route>();
  const asked = useSettled(JSON.stringify(typed), 300);
  const found = useLoad(async (): Promise<readonly Duplicate[]> => {
    const wanted = JSON.parse(asked) as Watched;
    return Object.values(wanted).every((text) => text.trim().length < 3)
      ? []
      : call<readonly Duplicate[]>("party.duplicates.find", wanted);
  }, [asked]);
  const candidates = found.data ?? [];
  return candidates.length === 0 ? null : (
    <DuplicateNotice
      candidates={candidates.map(({ id, name, phone, reasons }) => ({
        id,
        label: name,
        detail: [
          phone === "" ? "" : formatPhone(phone),
          ...reasons.map((reason) => REASONS[reason] ?? ""),
        ]
          .filter((part) => part !== "")
          .join(" · "),
      }))}
      onOpen={(id) => {
        onOpen();
        navigation.navigate({ view: "account", id });
      }}
    />
  );
};

type NewAccountDialogProps = {
  readonly kind: string;
  /** What was looked for and not found: the card opens with it. */
  readonly name?: string;
  readonly onClose: () => void;
  readonly onSaved: (id: string) => void;
};

/** Yeni cari: seven fields at most, and the cards that look like it while it is written. */
const NewAccountDialog: FC<NewAccountDialogProps> = ({
  kind,
  name = "",
  onClose,
  onSaved,
}) => {
  const { lower, profile } = useBooks();
  const [typed, setTyped] = useState({ ...NOTHING, name });
  // An opening debt in a foreign currency is valued by the rate typed beside it.
  const [currency, setCurrency] = useState("TRY");
  const onInput = (event: { target: EventTarget }): void => {
    const input = event.target as HTMLInputElement;
    if (input.name in NOTHING)
      setTyped((all) => ({ ...all, [input.name]: input.value }));
  };
  // The dialog owns its form; what is typed bubbles here (React's tree, not the page's).
  return (
    <div onInput={onInput}>
      <ProgramRecordDialog
        record="account"
        title={`Yeni ${lower("account")}`}
        fields={[
          ...asked(profile, NEW_FIELDS),
          kind === "customer" ? "opening_balance" : "opening_payable",
          ...(currency === "TRY" ? [] : ["opening_rate"]),
        ]}
        initial={{ kind, name, currency: "TRY" }}
        renderField={{
          name: ({ control, value, onChange }) => (
            <>
              <Input
                {...control}
                name="name"
                autoComplete="off"
                value={typeof value === "string" ? value : ""}
                onChange={(event) => onChange(event.target.value)}
              />
              <LikeIt typed={typed} onOpen={onClose} />
            </>
          ),
          currency: ({ control, onChange }) => (
            <Select
              {...control}
              label="Para birimi"
              value={currency}
              onChange={(next) => {
                setCurrency(next);
                onChange(next);
              }}
              options={[...CURRENCY_OPTIONS]}
            />
          ),
        }}
        onClose={onClose}
        onSaved={(row) => onSaved(row.id as string)}
      />
    </div>
  );
};

type EditAccountDialogProps = {
  readonly part: keyof typeof CARD_FIELDS;
  readonly row: NonNullable<ProgramRecordDialogProps["row"]>;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

const EDIT_TITLES: Readonly<Record<keyof typeof CARD_FIELDS, string>> = {
  card: "Bilgileri düzenle",
  invoice: "Fatura bilgileri",
  terms: "Limit, vade ve grup",
  opening: "Önceki borç",
};

/** One part of a card in its own dialog. */
const EditAccountDialog: FC<EditAccountDialogProps> = ({
  part,
  row,
  onClose,
  onSaved,
}) => {
  const { profile } = useBooks();
  return (
    <ProgramRecordDialog
      record="account"
      title={EDIT_TITLES[part]}
      row={row}
      fields={asked(
        profile,
        part === "opening" && row["currency"] === "TRY"
          ? ["opening_balance", "opening_payable"]
          : CARD_FIELDS[part]
      )}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
};

export { EditAccountDialog, NewAccountDialog };
