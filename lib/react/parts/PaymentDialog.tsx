import { fieldError, formatMoney, todayIso } from "@handijitcom/app-kit";
import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog, useAcceptQuestion } from "@handijitcom/app-kit/react";
import { OUTPUT } from "@handijitcom/engine-bookkeeping-and-finance";
import {
  Checkbox,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatDate,
  Input,
  MoneyInput,
  RateInput,
  ReadOnlyValue,
  Select,
  toast,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { balanceText, moneyText, useBooks, useSettled } from "../kit";
import { AccountField } from "./AccountField";
import type { AccountRow } from "./AccountField";

/** Money the cari pays, or money paid to it. */
type Way = "in" | "out";

type Place = {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
};
type Closing = {
  /** What is left of the amount once every open debt is closed. */
  readonly left: number;
  readonly targets: readonly {
    readonly label: string;
    readonly date: string;
    readonly amount: number;
  }[];
};

const METHODS: Readonly<Record<string, string>> = {
  cash: "cash",
  bank: "wire_transfer",
  pos: "card",
  credit_card: "card",
};
const HOW: Readonly<Record<string, string>> = {
  cash: "Nakit",
  bank: "Havale",
  pos: "Kart",
  credit_card: "Kredi kartı",
};
/** What a debt costs when it is paid early. */
type EarlyDebt = {
  readonly document: string;
  readonly discount: number;
  readonly payable: number;
  readonly reference: string;
  readonly lastDay: string;
};
/** The debts named under the amount; the rest are said by their count. */
const NAMED = 3;

type PaymentDialogProps = {
  readonly way: Way;
  readonly account: Pick<AccountRow, "balance" | "currency" | "id" | "name">;
  /** The document it is paid for: closed first, its open amount offered. */
  readonly document?: {
    readonly id: string;
    readonly number: string;
    readonly open: number;
    /** What is offered instead of all of it: the instalment that is due. */
    readonly offer?: number;
  };
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** Tahsil et, Ödeme yap: how much, where to, and which debts it closes. */
const PaymentDialog: FC<PaymentDialogProps> = ({
  way,
  account,
  document,
  onClose,
  onSaved,
}) => {
  const { call, has, print } = useBooks();
  const ask = useAcceptQuestion();
  const { balance, currency, id, name } = account;
  // A cari owes with a positive balance and is owed with a negative one.
  const owed = Math.max(way === "in" ? balance : -balance, 0);
  const offered =
    document?.offer ?? document?.open ?? (owed === 0 ? null : owed);
  const [chosen, setChosen] = useState<string | null>(null);
  const [date, setDate] = useState(todayIso());
  const [rate, setRate] = useState<number | null>(null);
  const [description, setDescription] = useState("");
  const [failure, setFailure] = useState<unknown>(null);
  const [isDiscounted, setDiscounted] = useState(false);
  // What was typed; until then the amount is what is offered, less the discount of that day.
  const [typed, setTyped] = useState<number | null | undefined>();
  const [isTouched, setTouched] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const isForeign = currency !== "TRY";
  const places = useLoad(async () => {
    const all = await call<readonly Place[]>("billing.places", { currency });
    // A credit card pays; a card machine takes money in.
    return all.filter(
      ({ kind }) => kind !== (way === "in" ? "credit_card" : "pos")
    );
  }, [currency, way]);
  const place =
    places.data?.find((each) => each.id === chosen) ?? places.data?.[0];
  // The discount of an early payment is offered to who pays us, and given only when ticked.
  const early = useLoad(async () => {
    if (way === "out" || date === "" || !has("schedules")) return [];
    const debts = await call<readonly EarlyDebt[]>(
      "schedules.discount.preview",
      { account: id, date }
    );
    return document === undefined
      ? debts
      : debts.filter((debt) => debt.document === document.id);
  }, [date, document?.id, id, way]);
  const debts = early.data ?? [];
  const discount = debts.reduce((sum, debt) => sum + debt.discount, 0);
  const amount =
    typed === undefined
      ? offered === null || !isDiscounted
        ? offered
        : offered - discount
      : typed;
  const asked = useSettled(String(amount ?? 0));
  // eslint-disable-next-line handijit/form-waits-for-its-reads -- only told: the payment is written whether or not it is there, and the engine works it out again
  const closing = useLoad(
    async () =>
      document !== undefined || Number(asked) <= 0
        ? null
        : call<Closing>("billing.allocate.preview", {
            account: id,
            amount: Number(asked),
            way,
          }),
    [asked, id, way]
  );
  const missing = {
    amount: amount === null || amount <= 0 ? "Tutarı yazın." : undefined,
    rate: isForeign && rate === null ? "Kuru yazın." : undefined,
    place:
      places.data !== null && place === undefined
        ? `${currency} cinsinden bir kasa ya da banka açın.`
        : undefined,
  };
  const errorOf = (field: string): { error?: string } => {
    const error =
      (isTouched ? missing[field as keyof typeof missing] : undefined) ??
      fieldError(failure, field);
    return error === undefined ? {} : { error };
  };
  const save = async (): Promise<void> => {
    setTouched(true);
    if (Object.values(missing).some((text) => text !== undefined)) return;
    if (place === undefined) return;
    setSaving(true);
    setFailure(null);
    try {
      const input = {
        account: id,
        amount,
        date,
        method: METHODS[place.kind],
        place: place.id,
        rate: isForeign ? rate : null,
        description: description.trim(),
        document: document?.id ?? null,
        discount: isDiscounted && discount > 0,
      };
      const money = await ask((yes) =>
        call<{ id: string }>(way === "in" ? "billing.collect" : "billing.pay", {
          ...input,
          ...yes,
        })
      );
      if (money === null) return;
      toast.success(
        `${name}: ${formatMoney(amount as never, currency)} ${way === "in" ? "tahsil edildi" : "ödendi"}.`,
        {
          action: {
            label: "Makbuz yazdır",
            onClick: () =>
              void print({ output: OUTPUT.receipt, record: money.id }),
          },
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
  const isNamed = ["amount", "rate", "date", "place"].some(
    (field) => fieldError(failure, field) !== undefined
  );
  // Told of the amount on screen alone; the data process works it out again as it writes.
  const isTold = !closing.isLoading && Number(asked) === (amount ?? 0);
  const targets = closing.data?.targets ?? [];
  const closes = [
    ...targets
      .slice(0, NAMED)
      .map(
        ({ amount: closed, date: day, label }) =>
          `${label || "Borç"} (${formatDate(day)}): ${moneyText(closed, currency)}`
      ),
    ...(targets.length > NAMED
      ? [`ve ${String(targets.length - NAMED)} borç daha`]
      : []),
    ...((closing.data?.left ?? 0) > 0
      ? [`Avans kalır: ${moneyText(closing.data?.left ?? 0, currency)}`]
      : []),
  ];
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${way === "in" ? "Tahsil et" : "Ödeme yap"} · ${name}`}
      submitLabel={way === "in" ? "Tahsil et" : "Öde"}
      onSubmit={save}
      reads={[places, early]}
      isSubmitting={isSaving}
      isDirty={amount !== offered || description !== ""}
      error={failure === null || isNamed ? undefined : sayError(failure)}
      testId="payment-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <ReadOnlyValue
            label={document === undefined ? "Güncel borç" : "Belge"}
            value={
              document === undefined
                ? balanceText(balance, currency)
                : `${document.number} · kalan ${moneyText(document.open, currency)}`
            }
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Tutar" isRequired {...errorOf("amount")}>
            {(field) => (
              <MoneyInput
                {...field}
                autoFocus
                minorDigits={2}
                currency={isForeign ? currency : "TL"}
                value={amount}
                onChange={setTyped}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field
            label={way === "in" ? "Nereye alındı" : "Nereden ödendi"}
            isRequired
            {...errorOf("place")}
          >
            {(field) => (
              <Select
                {...field}
                label={way === "in" ? "Nereye alındı" : "Nereden ödendi"}
                value={place?.id ?? ""}
                onChange={setChosen}
                options={(places.data ?? []).map((each) => ({
                  value: each.id,
                  label: `${HOW[each.kind] ?? ""} · ${each.name}`,
                }))}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Tarih" isRequired {...errorOf("date")}>
            {(field) => (
              <DateField
                {...field}
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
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
        {discount === 0 ? null : (
          <FormGridItem span={12}>
            <Checkbox
              label={`Erken ödeme iskontosu ver: ${moneyText(discount, currency)}`}
              hint={debts
                .slice(0, NAMED)
                .map(
                  ({ lastDay, payable, reference }) =>
                    `${reference || "Borç"}: ${formatDate(lastDay)} gününe kadar ${moneyText(payable, currency)}`
                )
                .join(" · ")}
              checked={isDiscounted}
              onChange={(event) => {
                setDiscounted(event.target.checked);
                if (offered !== null) setTyped(undefined);
              }}
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <Field label="Açıklama">
            {(field) => (
              <Input
                {...field}
                autoComplete="off"
                maxLength={300}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        {closes.length === 0 ? null : (
          <FormGridItem span={12}>
            <ReadOnlyValue
              label="Hangi faturaya sayılacak"
              value={isTold ? closes.join(" · ") : "Hesaplanıyor."}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

type CollectDialogProps = Pick<PaymentDialogProps, "onClose" | "onSaved">;

/** Tahsil et where no cari is open yet: whose money it is, then how much. */
const CollectDialog: FC<CollectDialogProps> = ({ onClose, onSaved }) => {
  const { say, term } = useBooks();
  const [account, setAccount] = useState<AccountRow | null>(null);
  const [isTouched, setTouched] = useState(false);
  return account === null ? (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Tahsil et"
      submitLabel="Devam"
      onSubmit={() => setTouched(true)}
      testId="collect-dialog"
    >
      <AccountField
        label={term("account")}
        value={account}
        onChange={setAccount}
        error={isTouched ? say("Cari seçin.") : undefined}
      />
    </WriteFormDialog>
  ) : (
    <PaymentDialog
      way="in"
      account={account}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
};

export type { Way };
export { CollectDialog, PaymentDialog };
