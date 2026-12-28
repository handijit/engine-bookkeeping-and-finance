import { fieldError, formatMoney, todayIso } from "@handijitcom/app-kit";
import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog, useAcceptQuestion } from "@handijitcom/app-kit/react";
import { addDays } from "@handijitcom/date";
import {
  DateField,
  Field,
  formatDate,
  FormGrid,
  FormGridItem,
  Input,
  MoneyInput,
  RateInput,
  ReadOnlyValue,
  Select,
  toast,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { moneyText, useBooks } from "../kit";

/** One line of Vadeler as its list answers it. */
type DueRow = {
  readonly id: string;
  readonly source_type: string;
  readonly source_id: string;
  readonly direction: "receivable" | "payable";
  readonly kind:
    | "invoice"
    | "opening"
    | "movement"
    | "planned"
    | "cheque"
    | "promissory_note";
  readonly account: string | null;
  /** The invoice the debt is of, when it is one's. */
  readonly document: string | null;
  readonly name: string;
  readonly reference: string;
  readonly description: string;
  readonly due_date: string;
  readonly original_date: string;
  /** What it was for before anything came of it. */
  readonly amount: number;
  readonly open_amount: number;
  readonly currency: string;
  /** The goods of its invoice, "" when it is no invoice's. */
  readonly contents: string | null;
  readonly phone: string | null;
  readonly days_late: number;
  readonly state: "overdue" | "today" | "waiting";
};

type DueDialogProps = {
  readonly due: DueRow;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** The error of a field out of a refusal. */
const refusedAt = (failure: unknown, field: string): { error?: string } => {
  const error = fieldError(failure, field);
  return error === undefined ? {} : { error };
};

/** Ertele: the day it is expected on instead; why, for who wants to write it. */
const PostponeDialog: FC<
  Omit<DueDialogProps, "due"> & {
    /** The debt's movement, whose it is and the day it is expected on. */
    readonly due: Pick<DueRow, "due_date" | "id" | "name">;
  }
> = ({ due, onClose, onSaved }) => {
  const { call } = useBooks();
  const today = todayIso();
  const first = addDays(due.due_date > today ? due.due_date : today, 7);
  const [day, setDay] = useState(first);
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState<unknown>(null);
  const [isSaving, setSaving] = useState(false);
  const save = async (): Promise<void> => {
    setSaving(true);
    setFailure(null);
    try {
      await call("schedules.postpone", {
        id: due.id,
        dueDate: day,
        reason: reason.trim(),
      });
      toast.success(`${due.name}: vade ${formatDate(day)} gününe ertelendi.`);
      onSaved();
      onClose();
    } catch (error) {
      setFailure(error);
    } finally {
      setSaving(false);
    }
  };
  const isNamed = ["dueDate", "reason"].some(
    (field) => fieldError(failure, field) !== undefined
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Ertele · ${due.name}`}
      submitLabel="Ertele"
      onSubmit={save}
      isSubmitting={isSaving}
      isDirty={reason !== "" || day !== first}
      error={failure === null || isNamed ? undefined : sayError(failure)}
      testId="postpone-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <ReadOnlyValue
            label="Şimdiki vade"
            value={formatDate(due.due_date)}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <Field
            label="Yeni vade"
            isRequired
            {...refusedAt(failure, "dueDate")}
          >
            {(field) => (
              <DateField
                {...field}
                value={day}
                onChange={(event) => setDay(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Neden" {...refusedAt(failure, "reason")}>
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

/** Öde: a planned payment paid out of a till, a bank or a card. */
const PlannedPaymentDialog: FC<DueDialogProps> = ({
  due,
  onClose,
  onSaved,
}) => {
  const { call } = useBooks();
  const ask = useAcceptQuestion();
  const { currency, id, name, open_amount: planned } = due;
  const [amount, setAmount] = useState<number | null>(planned);
  const [chosen, setChosen] = useState<string | null>(null);
  const [date, setDate] = useState(todayIso());
  const [rate, setRate] = useState<number | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [isTouched, setTouched] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const places = useLoad(async () => {
    const all = await call<
      readonly { id: string; name: string; kind: string }[]
    >("billing.places", { currency });
    return all.filter(({ kind }) => kind !== "pos");
  }, [currency]);
  const place = chosen ?? places.data?.[0]?.id ?? null;
  const isForeign = currency !== "TRY";
  const missing = {
    amount: amount === null || amount <= 0 ? "Tutarı yazın." : undefined,
    account:
      places.data !== null && place === null
        ? "Önce bir kasa ya da banka açın."
        : undefined,
    rate: isForeign && rate === null ? "Kuru yazın." : undefined,
  };
  const errorOf = (field: keyof typeof missing): { error?: string } => {
    const own = isTouched ? missing[field] : undefined;
    return own === undefined ? refusedAt(failure, field) : { error: own };
  };
  const save = async (): Promise<void> => {
    setTouched(true);
    if (
      place === null ||
      Object.values(missing).some((text) => text !== undefined)
    )
      return;
    setSaving(true);
    setFailure(null);
    try {
      const input = { id, place, amount, date, rate };
      const isPaid = await ask(async (yes) => {
        await call("schedules.planned.pay", { ...input, ...yes });
        return true;
      });
      if (isPaid === null) return;
      toast.success(
        `${name}: ${formatMoney(amount as never, currency)} ödendi.`
      );
      onSaved();
      onClose();
    } catch (error) {
      setFailure(error);
    } finally {
      setSaving(false);
    }
  };
  const isNamed = ["amount", "account", "rate"].some(
    (field) => fieldError(failure, field) !== undefined
  );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Öde · ${name}`}
      submitLabel="Öde"
      onSubmit={save}
      isSubmitting={isSaving}
      isDirty={amount !== planned}
      error={failure === null || isNamed ? undefined : sayError(failure)}
      reads={[places]}
      testId="planned-payment-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <ReadOnlyValue
            label="Planlanan"
            value={`${moneyText(planned, currency)} · ${formatDate(due.due_date)}`}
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
                onChange={setAmount}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Nereden ödendi" isRequired {...errorOf("account")}>
            {(field) => (
              <Select
                {...field}
                label="Nereden ödendi"
                value={place ?? ""}
                onChange={setChosen}
                options={(places.data ?? []).map((each) => ({
                  value: each.id,
                  label: each.name,
                }))}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Tarih" isRequired>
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
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { DueRow };
export { PlannedPaymentDialog, PostponeDialog };
