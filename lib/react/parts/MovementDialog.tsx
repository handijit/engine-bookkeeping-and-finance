import { fieldError, formatMoney, todayIso } from "@handijitcom/app-kit";
import {
  sayError,
  useLoad,
  useTakenBack,
} from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  MOVEMENT_SIDES,
  quickTextOf,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { QuickText } from "@handijitcom/engine-bookkeeping-and-finance";
import {
  Alert,
  Button,
  ChipGroup,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  MoneyInput,
  RateInput,
  SegmentedControl,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { useAct, useBooks } from "../kit";
import type { Page } from "../kit";
import { AccountField } from "./AccountField";
import type { AccountRow } from "./AccountField";
import { PaymentDialog } from "./PaymentDialog";

type Side = (typeof MOVEMENT_SIDES)[number]["value"];
type ReadyText = QuickText & { readonly id: string };

type MovementDialogProps = {
  /** The cari it is written to; none: the dialog asks. */
  readonly account?: AccountRow;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** Ready sentences offered as chips; the rest are reached by their shortcut. */
const CHIPS = 5;

/** Hızlı hareket: a line of the notebook; a ready sentence fills its side and amount. */
const MovementDialog: FC<MovementDialogProps> = ({
  account: given,
  onClose,
  onSaved,
}) => {
  const { call, say, term } = useBooks();
  const act = useAct();
  const takenBack = useTakenBack();
  const today = todayIso();
  const [account, setAccount] = useState<AccountRow | null>(given ?? null);
  const [side, setSide] = useState<Side>("debit");
  const [amount, setAmount] = useState<number | null>(null);
  const [description, setDescription] = useState("");
  const [date, setDate] = useState(today);
  const [due, setDue] = useState("");
  const [rate, setRate] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [asksReason, setAsksReason] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [isTouched, setTouched] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [isCollecting, setCollecting] = useState(false);
  const texts = useLoad(
    () =>
      call<Page<ReadyText>>("party.quick-text:list", {
        filters: { scope: ["party_movement"] },
        limit: 200,
      }),
    []
  );
  const ready = texts.data?.rows ?? [];
  const isForeign = account !== null && account.currency !== "TRY";

  const fill = (text: ReadyText): void => {
    setDescription(text.text);
    if (text.side === "debit" || text.side === "credit") setSide(text.side);
    if (text.default_amount !== null && amount === null)
      setAmount(text.default_amount);
  };
  const choose = (next: AccountRow | null): void => {
    // The rate typed was the other currency's, and the reason another cari's limit's.
    if (next?.currency !== account?.currency) setRate(null);
    setAsksReason(false);
    setReason("");
    setFailure(null);
    setAccount(next);
  };
  const missing = {
    account: account === null ? say("Cari seçin.") : undefined,
    amount: amount === null || amount <= 0 ? "Tutarı yazın." : undefined,
    rate: isForeign && rate === null ? "Kuru yazın." : undefined,
    reason: asksReason && reason.trim() === "" ? "Nedeni yazın." : undefined,
  };
  const errorOf = (field: string): { error?: string } => {
    const error =
      (isTouched ? missing[field as keyof typeof missing] : undefined) ??
      fieldError(failure, field);
    return error === undefined ? {} : { error };
  };
  const save = async (): Promise<void> => {
    // Enter saves without leaving the field: a shortcut typed last is written out first.
    const text = quickTextOf(ready, description);
    if (text !== null) {
      fill(text);
      const isOther =
        (text.side === "debit" || text.side === "credit") && text.side !== side;
      // A side or an amount that changes is seen before it is written.
      if (isOther || (text.default_amount !== null && amount === null)) return;
    }
    setTouched(true);
    if (Object.values(missing).some((text) => text !== undefined)) return;
    setSaving(true);
    setFailure(null);
    try {
      const line = await call<{ id: string; version: number }>(
        "party.quickMovement",
        {
          account: account?.id,
          amount,
          side,
          description: text?.text ?? description.trim(),
          date,
          due_date: side === "credit" || due === "" ? null : due,
          rate: isForeign ? rate : null,
          reason: asksReason ? reason.trim() : "",
        }
      );
      toast.success(
        `${account?.name ?? ""}: ${formatMoney(amount as never, account?.currency)} ${side === "debit" ? "borç" : "alacak"} yazıldı.`,
        {
          action: {
            label: "Geri al",
            onClick: () => {
              void act(
                "party.movement:remove",
                line,
                "Hareket geri alındı."
              ).then((done) => {
                // The user may have opened another screen meanwhile.
                if (done) takenBack();
              });
            },
          },
        }
      );
      onSaved();
      onClose();
    } catch (error) {
      if (fieldError(error, "reason") !== undefined) {
        setAsksReason(true);
        setTouched(false);
      }
      setFailure(error);
    } finally {
      setSaving(false);
    }
  };
  const isNamed = [
    "account",
    "amount",
    "rate",
    "reason",
    "due_date",
    "date",
  ].some((field) => fieldError(failure, field) !== undefined);
  if (isCollecting && account !== null)
    return (
      <PaymentDialog
        way="in"
        account={account}
        onClose={onClose}
        onSaved={onSaved}
      />
    );
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={
        given === undefined ? "Hızlı hareket" : `Hızlı hareket · ${given.name}`
      }
      submitLabel="Kaydet"
      onSubmit={save}
      reads={[texts]}
      isSubmitting={isSaving}
      isDirty={
        amount !== null || description !== "" || account !== (given ?? null)
      }
      error={failure === null || isNamed ? undefined : sayError(failure)}
      testId="movement-dialog"
    >
      <FormGrid>
        {given === undefined ? (
          <FormGridItem span={12}>
            <AccountField
              label={term("account")}
              value={account}
              onChange={choose}
              {...errorOf("account")}
            />
          </FormGridItem>
        ) : null}
        <FormGridItem span={6}>
          <Field label="Yön">
            {(field) => (
              <SegmentedControl<Side>
                {...field}
                label="Yön"
                value={side}
                onChange={setSide}
                options={MOVEMENT_SIDES.map(({ value, label }) => ({
                  value,
                  label,
                }))}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Tutar" isRequired {...errorOf("amount")}>
            {(field) => (
              <MoneyInput
                {...field}
                minorDigits={2}
                currency={isForeign ? account.currency : "TL"}
                value={amount}
                onChange={setAmount}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="Açıklama"
            {...(ready.length === 0
              ? {}
              : { hint: "Hazır açıklamanın kısayolunu da yazabilirsiniz." })}
          >
            {(field) => (
              <Input
                {...field}
                autoComplete="off"
                maxLength={300}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                onBlur={() => {
                  const text = quickTextOf(ready, description);
                  if (text !== null) fill(text);
                }}
              />
            )}
          </Field>
          {ready.length === 0 ? null : (
            <ChipGroup
              label="Hazır açıklamalar"
              value={ready.find(({ text }) => text === description)?.id ?? ""}
              options={ready
                .slice(0, CHIPS)
                .map(({ id, text }) => ({ value: id, label: text }))}
              onChange={(id) => {
                const text = ready.find((each) => each.id === id);
                if (text !== undefined) fill(text);
              }}
            />
          )}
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
        {side === "credit" ? null : (
          <FormGridItem span={6}>
            <Field label="Vade" {...errorOf("due_date")}>
              {(field) => (
                <DateField
                  {...field}
                  value={due}
                  min={date}
                  onChange={(event) => setDue(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        {side === "credit" ? (
          <FormGridItem span={12}>
            <Alert tone="info">
              {`Bu kayıt ${account !== null && account.balance < 0 ? "alacağı yazar" : "borcu düşer"}, kasaya para yazmaz. `}
              Para aldıysanız{" "}
              <Button
                type="button"
                variant={UIVariant.GHOST}
                size={UISize.SMALL}
                disabled={account === null}
                onClick={() => setCollecting(true)}
              >
                Tahsil et
              </Button>
            </Alert>
          </FormGridItem>
        ) : null}
        {isForeign ? (
          <FormGridItem span={6}>
            <Field
              label={`Kur (1 ${account.currency} kaç TL)`}
              isRequired
              {...errorOf("rate")}
            >
              {(field) => (
                <RateInput {...field} value={rate} onChange={setRate} />
              )}
            </Field>
          </FormGridItem>
        ) : null}
        {asksReason ? (
          <FormGridItem span={12}>
            <Alert tone="warning">
              {say(
                "Bu hareket cari için belirlenen risk limitini aşıyor. Yine de yazmak için nedenini belirtin."
              )}
            </Alert>
            <Field
              label="Limit aşımının nedeni"
              isRequired
              {...(isTouched ? errorOf("reason") : {})}
            >
              {(field) => (
                <Input
                  {...field}
                  maxLength={200}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        ) : null}
      </FormGrid>
    </WriteFormDialog>
  );
};

export { MovementDialog };
