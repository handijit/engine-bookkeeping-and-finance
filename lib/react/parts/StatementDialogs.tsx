import { fieldError, todayIso } from "@handijitcom/app-kit";
import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog, useAcceptQuestion } from "@handijitcom/app-kit/react";
import { VAT_TIERS, vatRateOn } from "@handijitcom/domain-tax";
import {
  Checkbox,
  Combobox,
  Field,
  formatDate,
  FormGrid,
  FormGridItem,
  Input,
  RateInput,
  ReadOnlyValue,
  Select,
  toast,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { moneyText, useBooks } from "../kit";
import type { Page } from "../kit";
import { AccountField } from "./AccountField";
import type { AccountRow } from "./AccountField";
import type { MoneyAccount } from "./MoneyDialogs";

/** A line of the bank's statement as its list answers it. */
type StatementRow = {
  readonly id: string;
  readonly version: number;
  readonly account: string;
  readonly date: string;
  readonly description: string;
  readonly counterparty: string;
  readonly amount: number;
  readonly currency: string;
  readonly state: "waiting" | "partial" | "matched" | "ignored";
  readonly ignore_reason: string;
};

type Target =
  | { readonly kind: "movement"; readonly movement: string }
  | {
      readonly kind: "account";
      readonly account: string;
      readonly document: string | null;
    }
  | {
      readonly kind: "category";
      readonly category: string;
      readonly vatRate: number | null;
    }
  | { readonly kind: "transfer"; readonly place: string };

/** What the desk offers for a line. */
type Offer = {
  readonly line: string;
  readonly label: string;
  readonly isSure: boolean;
  readonly target: Target;
};

type LineDialogProps = {
  readonly line: StatementRow;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** What the line says, at the head of each of its dialogs. */
const LineFacts: FC<{ readonly line: StatementRow }> = ({ line }) => (
  <>
    <FormGridItem span={6}>
      <ReadOnlyValue
        label={line.amount > 0 ? "Bankaya giren" : "Bankadan çıkan"}
        value={`${moneyText(Math.abs(line.amount), line.currency)} · ${formatDate(line.date)}`}
      />
    </FormGridItem>
    <FormGridItem span={6}>
      <ReadOnlyValue
        label="Ekstre açıklaması"
        value={
          [line.counterparty, line.description].filter(Boolean).join(" · ") ||
          "–"
        }
      />
    </FormGridItem>
  </>
);

const NO_VAT = "none";

/** The VAT rates in force on a day, for a receipt whose VAT is taken apart. */
const vatOptions = (day: string) => [
  { value: NO_VAT, label: "KDV ayrılmasın" },
  ...VAT_TIERS.flatMap((tier) => vatRateOn(tier, day) ?? [])
    .sort((one, other) => other - one)
    .map((rate) => ({
      value: String(rate),
      label: `%${(rate / 100).toLocaleString("tr-TR")} KDV dahil`,
    })),
];

type MatchDialogProps = LineDialogProps & { readonly offer?: Offer };

/** Eşleştir: what a line of the statement is, starting from what is offered for it. */
const MatchDialog: FC<MatchDialogProps> = ({
  line,
  offer,
  onClose,
  onSaved,
}) => {
  const { call, lower, say, term } = useBooks();
  const ask = useAcceptQuestion();
  const { amount, currency, id } = line;
  const isIn = amount > 0;
  const first = offer?.target ?? null;
  const [kind, setKind] = useState<Target["kind"]>(first?.kind ?? "account");
  const [picked, setPicked] = useState<AccountRow | null | undefined>();
  const [sort, setCategory] = useState(
    first?.kind === "category" ? first.category : null
  );
  const [vat, setVat] = useState(NO_VAT);
  const [isKept, setKept] = useState(false);
  const [place, setPlace] = useState("");
  const [moved, setMovement] = useState(
    first?.kind === "movement" ? first.movement : ""
  );
  const [rate, setRate] = useState<number | null>(null);
  const [isTouched, setTouched] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const lists = useLoad(async () => {
    const [categories, places, movements, offered] = await Promise.all([
      call<Page<{ id: string; path: string }>>("treasury.category:list", {
        filters: { kind: [isIn ? "income" : "expense"] },
        limit: 200,
      }),
      call<Page<MoneyAccount>>("treasury.account:list", {
        filters: { active: true },
        limit: 200,
      }),
      call<readonly { id: string; date: string; words: string }[]>(
        "reconciliation.candidates",
        { line: id }
      ),
      first?.kind === "account"
        ? call<AccountRow>("party.account:get", first.account)
        : null,
    ]);
    return {
      categories: categories.rows,
      places: places.rows.filter(
        (each) => each.id !== line.account && each.currency === currency
      ),
      movements,
      offered,
    };
  }, [id]);
  const data = lists.data;
  const account = picked === undefined ? (data?.offered ?? null) : picked;
  // An offer that is no longer on the list is not written unseen.
  const category = data?.categories.some((each) => each.id === sort)
    ? sort
    : null;
  const movement = data?.movements.some((each) => each.id === moved)
    ? moved
    : "";
  const isForeign = currency !== "TRY" && kind !== "movement";

  const missing: Readonly<Record<string, string | undefined>> = {
    target: {
      account: account === null ? `Bir ${lower("account")} seçin.` : undefined,
      category: category === null ? "Bir tür seçin." : undefined,
      transfer: place === "" ? "Öteki kasa ya da bankayı seçin." : undefined,
      movement: movement === "" ? "Programdaki hareketi seçin." : undefined,
    }[kind],
    rate: isForeign && rate === null ? "Kuru yazın." : undefined,
  };
  const errorOf = (field: string): { error?: string } => {
    const error =
      (isTouched ? missing[field] : undefined) ?? fieldError(failure, field);
    return error === undefined ? {} : { error };
  };
  const targetOf = (): Target => {
    switch (kind) {
      case "account": {
        const chosen = (account as AccountRow).id;
        return {
          kind,
          account: chosen,
          // The document the line named stays its own only for the cari it was offered with.
          document:
            first?.kind === "account" && first.account === chosen
              ? first.document
              : null,
        };
      }
      case "category":
        return {
          kind,
          category: category as string,
          vatRate: vat === NO_VAT ? null : Number(vat),
        };
      case "transfer":
        return { kind, place };
      case "movement":
        return { kind, movement };
    }
  };
  const save = async (): Promise<void> => {
    setTouched(true);
    if (Object.values(missing).some((text) => text !== undefined)) return;
    setSaving(true);
    setFailure(null);
    try {
      const done = await ask((yes) =>
        call<{ unkept: number }>("reconciliation.match", {
          items: [
            {
              line: id,
              target: targetOf(),
              rate: isForeign ? rate : null,
              keep: kind === "category" && isKept,
            },
          ],
          ...yes,
        })
      );
      if (done === null) return;
      toast.success(
        "Ekstre satırı eşleşti.",
        done.unkept === 0
          ? {}
          : {
              description:
                "Açıklamasında ayırt edici sözcük olmadığı için kural yazılmadı.",
            }
      );
      onSaved();
      onClose();
    } catch (error) {
      setFailure(error);
    } finally {
      setSaving(false);
    }
  };
  const isNamed = ["target", "rate"].some(
    (field) => fieldError(failure, field) !== undefined
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Ekstre satırını eşleştir"
      submitLabel="Eşleştir"
      onSubmit={save}
      isSubmitting={isSaving}
      reads={[lists]}
      isDirty={picked !== undefined || place !== "" || isKept || rate !== null}
      error={failure === null || isNamed ? undefined : sayError(failure)}
      testId="match-dialog"
    >
      <FormGrid>
        <LineFacts line={line} />
        <FormGridItem span={12}>
          <Field label="Bu para nedir" isRequired>
            {(field) => (
              <Select<Target["kind"]>
                {...field}
                label="Bu para nedir"
                value={kind}
                onChange={(next) => {
                  setKind(next);
                  setTouched(false);
                  setFailure(null);
                }}
                options={[
                  {
                    value: "account",
                    label: isIn ? "Tahsilat" : say("Cariye ödeme"),
                  },
                  { value: "category", label: isIn ? "Gelir" : "Gider" },
                  {
                    value: "transfer",
                    label: "Kendi kasa ya da bankamla virman",
                  },
                  { value: "movement", label: "Programda zaten yazılı" },
                ]}
              />
            )}
          </Field>
        </FormGridItem>
        {kind === "account" ? (
          <FormGridItem span={12}>
            <AccountField
              label={term("account")}
              value={account}
              onChange={setPicked}
              error={errorOf("target").error}
            />
          </FormGridItem>
        ) : null}
        {kind === "category" ? (
          <>
            <FormGridItem span={6}>
              <Field label="Tür" isRequired {...errorOf("target")}>
                {(field) => (
                  <Combobox
                    {...field}
                    label="Tür"
                    value={category}
                    onChange={setCategory}
                    isClearable={false}
                    labels={{
                      placeholder: "Seçin",
                      searchPlaceholder: "Tür adı",
                      emptyMessage: "Bu aramayla tür yok.",
                      clearLabel: "Temizle",
                    }}
                    options={(data?.categories ?? []).map((each) => ({
                      value: each.id,
                      label: each.path,
                    }))}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={6}>
              <Field label="KDV">
                {(field) => (
                  <Select
                    {...field}
                    label="KDV"
                    value={vat}
                    onChange={setVat}
                    options={vatOptions(line.date || todayIso())}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={12}>
              <Checkbox
                label="Benzer açıklamalı satırlara da öner"
                hint="Kural, Kasa ve banka › Eşleştirme kuralları'na yazılır."
                checked={isKept}
                onChange={(event) => setKept(event.target.checked)}
              />
            </FormGridItem>
          </>
        ) : null}
        {kind === "transfer" ? (
          <FormGridItem span={12}>
            <Field
              label={isIn ? "Nereden geldi" : "Nereye gitti"}
              isRequired
              {...errorOf("target")}
            >
              {(field) => (
                <Select
                  {...field}
                  label={isIn ? "Nereden geldi" : "Nereye gitti"}
                  value={place}
                  onChange={setPlace}
                  options={(data?.places ?? []).map((each) => ({
                    value: each.id,
                    label: each.name,
                  }))}
                />
              )}
            </Field>
          </FormGridItem>
        ) : null}
        {kind === "movement" ? (
          <FormGridItem span={12}>
            <Field
              label="Programdaki hareket"
              isRequired
              hint={
                data?.movements.length === 0
                  ? "Bu bankada aynı tutarda, eşleşmemiş hareket yok."
                  : "Bu bankanın aynı tutardaki hareketleri."
              }
              {...errorOf("target")}
            >
              {(field) => (
                <Select
                  {...field}
                  label="Programdaki hareket"
                  value={movement}
                  onChange={setMovement}
                  options={(data?.movements ?? []).map(
                    ({ date, id: value, words }) => ({
                      value,
                      label: `${formatDate(date)} · ${words || "Açıklamasız"}`,
                    })
                  )}
                />
              )}
            </Field>
          </FormGridItem>
        ) : null}
        {isForeign ? (
          <FormGridItem span={6}>
            <Field
              label={`Kur (1 ${currency} kaç TL)`}
              isRequired
              {...errorOf("rate")}
            >
              {(field) => (
                <RateInput {...field} value={rate} onChange={setRate} />
              )}
            </Field>
          </FormGridItem>
        ) : null}
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Eşleşmeyi kaldır: the bond alone, or the money written with it too. */
const UnmatchDialog: FC<LineDialogProps> = ({ line, onClose, onSaved }) => {
  const { call } = useBooks();
  const [takeBack, setTakeBack] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      await call("reconciliation.unmatch", { line: line.id, takeBack });
      toast.success("Eşleşme kaldırıldı.");
      onSaved();
      onClose();
    } catch (error) {
      setFailure(error);
    } finally {
      setSaving(false);
    }
  };
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Eşleşmeyi kaldır"
      submitLabel="Eşleşmeyi kaldır"
      onSubmit={save}
      isSubmitting={isSaving}
      isDirty={takeBack}
      error={failure === null ? undefined : sayError(failure)}
      testId="unmatch-dialog"
    >
      <FormGrid>
        <LineFacts line={line} />
        <FormGridItem span={12}>
          <Checkbox
            label="Programdaki hareketi de geri al"
            hint="İşaretlemezseniz hareket kalır, yalnız ekstre satırı yeniden bekler."
            checked={takeBack}
            onChange={(event) => setTakeBack(event.target.checked)}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Yok say: a line that is nothing of the program's, and why. */
const IgnoreDialog: FC<LineDialogProps> = ({ line, onClose, onSaved }) => {
  const { call } = useBooks();
  const [reason, setReason] = useState("");
  const [isSaving, setSaving] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const error = fieldError(failure, "reason");
  const save = async (): Promise<void> => {
    setSaving(true);
    setFailure(null);
    try {
      await call("reconciliation.ignore", {
        line: line.id,
        version: line.version,
        reason,
      });
      toast.success("Ekstre satırı yok sayıldı.");
      onSaved();
      onClose();
    } catch (cause) {
      setFailure(cause);
    } finally {
      setSaving(false);
    }
  };
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Ekstre satırını yok say"
      submitLabel="Yok say"
      onSubmit={save}
      isSubmitting={isSaving}
      isDirty={reason !== ""}
      error={
        failure === null || error !== undefined ? undefined : sayError(failure)
      }
      testId="ignore-dialog"
    >
      <FormGrid>
        <LineFacts line={line} />
        <FormGridItem span={12}>
          <Field
            label="Neden"
            isRequired
            {...(error === undefined ? {} : { error })}
          >
            {(field) => (
              <Input
                {...field}
                autoComplete="off"
                autoFocus
                maxLength={300}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { Offer, StatementRow };
export { IgnoreDialog, MatchDialog, UnmatchDialog };
