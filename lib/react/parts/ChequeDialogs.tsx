import { fieldError, todayIso } from "@handijitcom/app-kit";
import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import type { Load } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog, useAcceptQuestion } from "@handijitcom/app-kit/react";
import type {
  Cheque,
  ChequeDirection,
  ChequeKind,
  ChequeStatus,
} from "@handijitcom/domain-treasury";
import { findTransition } from "@handijitcom/domain-treasury";
import {
  CHEQUE_KINDS,
  OUTPUT,
} from "@handijitcom/engine-bookkeeping-and-finance";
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
import type { FC, ReactNode } from "react";

import { moneyText, useBooks } from "../kit";
import { AccountField } from "./AccountField";
import type { AccountRow } from "./AccountField";
import { kindOfCheque, MOVES } from "./cheques";
import type { ChequeRow } from "./cheques";

type Errors = Readonly<Record<string, string | undefined>>;
const BASE_CURRENCY = "TRY";

/** The first sentence a field has to say: what is missing, or what the refusal says of it. */
const errorIn = (
  errors: Errors,
  failure: unknown,
  field: string,
  refused = field
): { error?: string } => {
  const error = errors[field] ?? fieldError(failure, refused);
  return error === undefined ? {} : { error };
};

type TextFieldProps = {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly error?: string;
  readonly hint?: string;
  readonly isRequired?: boolean;
  readonly isFirst?: boolean;
  readonly maxLength?: number;
};

const TextField: FC<TextFieldProps> = ({
  label,
  value,
  onChange,
  error,
  hint,
  isRequired = false,
  isFirst = false,
  maxLength = 120,
}) => (
  <Field
    label={label}
    isRequired={isRequired}
    {...(error === undefined ? {} : { error })}
    {...(hint === undefined ? {} : { hint })}
  >
    {(field) => (
      <Input
        {...field}
        autoComplete="off"
        autoFocus={isFirst}
        maxLength={maxLength}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    )}
  </Field>
);

type ChequeEntryDialogProps = {
  readonly direction: ChequeDirection;
  /** The cari it is taken from or given to; asked when it is not known. */
  readonly account?: AccountRow;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** Çek ya da senet al, ver: one cheque or note, written to the cari as it is entered. */
const ChequeEntryDialog: FC<ChequeEntryDialogProps> = ({
  direction,
  account: known,
  onClose,
  onSaved,
}) => {
  const { call, print, say, term } = useBooks();
  const ask = useAcceptQuestion();
  const isTaken = direction === "received";
  const [account, setAccount] = useState<AccountRow | null>(known ?? null);
  const [kind, setKind] = useState<ChequeKind>("cheque");
  const [number, setNumber] = useState("");
  const [bank, setBank] = useState("");
  const [drawer, setDrawer] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [due, setDue] = useState("");
  const [date, setDate] = useState(todayIso());
  const [rate, setRate] = useState<number | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [isTouched, setTouched] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const currency = account?.currency ?? BASE_CURRENCY;
  const isForeign = currency !== BASE_CURRENCY;
  const missing: Errors = {
    account: account === null ? `${term("account")} seçin.` : undefined,
    number: number.trim() === "" ? "Evrak numarasını yazın." : undefined,
    bank:
      kind === "cheque" && bank.trim() === ""
        ? "Çekin bankasını yazın."
        : undefined,
    amount: amount === null || amount <= 0 ? "Tutarı yazın." : undefined,
    due: due === "" ? "Vadesini yazın." : undefined,
    rate: isForeign && rate === null ? "Kuru yazın." : undefined,
  };
  const errorOf = (field: string, refused?: string): { error?: string } =>
    errorIn(isTouched ? missing : {}, failure, field, refused);
  const save = async (): Promise<void> => {
    setTouched(true);
    if (
      account === null ||
      Object.values(missing).some((text) => text !== undefined)
    )
      return;
    setSaving(true);
    setFailure(null);
    try {
      const input = {
        account: account.id,
        date,
        rate: isForeign ? rate : null,
        items: [
          {
            kind,
            number: number.trim(),
            due_date: due,
            amount,
            bank: bank.trim(),
            drawer: drawer.trim(),
            issue_date: isTaken ? null : date,
          },
        ],
      };
      const written = await ask((yes) =>
        call<{ readonly bordro: string }>(
          isTaken ? "cheques.receive" : "cheques.issue",
          { ...input, ...yes }
        )
      );
      if (written === null) return;
      const { bordro } = written;
      toast.success(
        `${account.name}: ${kindOfCheque(kind).toLocaleLowerCase("tr-TR")} ${number.trim()} ${isTaken ? "alındı" : "verildi"}.`,
        {
          action: {
            label: "Bordro yazdır",
            onClick: () =>
              void print({ output: OUTPUT.bordro, record: bordro }),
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
  const isNamed = [
    "account",
    "date",
    "rate",
    "items.0.number",
    "items.0.bank",
    "items.0.amount",
    "items.0.due_date",
  ].some((field) => fieldError(failure, field) !== undefined);
  const title = `Çek ya da senet ${isTaken ? "al" : "ver"}`;
  return (
    <WriteFormDialog
      isOpen
      size="standard"
      onClose={onClose}
      title={known === undefined ? title : `${title} · ${known.name}`}
      submitLabel="Kaydet"
      onSubmit={save}
      isSubmitting={isSaving}
      isDirty={number !== "" || amount !== null || due !== "" || bank !== ""}
      error={failure === null || isNamed ? undefined : sayError(failure)}
      testId="cheque-entry"
    >
      <FormGrid>
        {known === undefined ? (
          <FormGridItem span={12}>
            <AccountField
              label={isTaken ? "Kimden" : "Kime"}
              value={account}
              onChange={(next) => {
                // The rate typed was the other currency's.
                if (next?.currency !== account?.currency) setRate(null);
                setAccount(next);
              }}
              error={errorOf("account").error}
            />
          </FormGridItem>
        ) : null}
        <FormGridItem span={6}>
          <Field label="Tür" isRequired>
            {(field) => (
              <Select
                {...field}
                label="Tür"
                value={kind}
                onChange={(next) => setKind(next as ChequeKind)}
                options={[...CHEQUE_KINDS]}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <TextField
            label="Evrak no"
            isRequired
            isFirst={known !== undefined}
            maxLength={40}
            value={number}
            onChange={setNumber}
            {...errorOf("number", "items.0.number")}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <Field
            label="Tutar"
            isRequired
            {...errorOf("amount", "items.0.amount")}
          >
            {(field) => (
              <MoneyInput
                {...field}
                minorDigits={2}
                currency={isForeign ? currency : "TL"}
                value={amount}
                onChange={setAmount}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field
            label="Vade"
            isRequired
            {...errorOf("due", "items.0.due_date")}
          >
            {(field) => (
              <DateField
                {...field}
                value={due}
                onChange={(event) => setDue(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        {kind === "cheque" ? (
          <FormGridItem span={6}>
            <TextField
              label="Banka"
              isRequired
              value={bank}
              onChange={setBank}
              {...errorOf("bank", "items.0.bank")}
            />
          </FormGridItem>
        ) : null}
        {isTaken ? (
          <FormGridItem span={6}>
            <TextField
              label={kind === "cheque" ? "Keşideci" : "Borçlu"}
              hint={say("Carinin kendisiyse boş bırakın.")}
              value={drawer}
              onChange={setDrawer}
            />
          </FormGridItem>
        ) : null}
        <FormGridItem span={6}>
          <Field
            label={isTaken ? "Alındığı gün" : "Verildiği gün"}
            isRequired
            {...errorOf("date")}
          >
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

/** One cheque as `cheques.view` answers it. */
type ChequeView = {
  readonly cheque: Cheque;
  readonly next: readonly ChequeStatus[];
  readonly presentedUntil: string | null;
  readonly bankLiability: number | null;
  readonly events: readonly {
    readonly id: string;
    readonly date: string;
    readonly status: ChequeStatus;
    readonly bordro: string | null;
    readonly place: string | null;
    readonly party: string | null;
    readonly bankNote: string | null;
    readonly bankLiability: number | null;
    readonly note: string | null;
    readonly isTakenBack: boolean;
    readonly isReversal: boolean;
  }[];
};

type Moved = Pick<
  ChequeRow,
  "amount" | "currency" | "direction" | "id" | "kind" | "status"
>;
type MoveForm = {
  readonly content: ReactNode;
  readonly isDirty: boolean;
  /** What is missing, shown at its field from now on; null when nothing is. */
  readonly check: () => string | null;
  /** Moves the cheques and says so; a refusal is thrown and shown at its field. */
  readonly run: () => Promise<void>;
  /** The refusal no field on screen says. */
  readonly error: string | undefined;
  /** What the step's offers are read from: nothing is written before them. */
  readonly reads: readonly Load<unknown>[];
};

/** The questions of one step for the cheques that take it together. */
const useMoveForm = (cheques: readonly Moved[], to: ChequeStatus): MoveForm => {
  const { call, print, term } = useBooks();
  const [first] = cheques;
  const step =
    first === undefined
      ? undefined
      : findTransition(first.direction, first.status, to);
  const currency = first?.currency ?? BASE_CURRENCY;
  const isForeign = currency !== BASE_CURRENCY;
  const only = cheques.length === 1 ? (first?.id ?? null) : null;
  // The bank a cheque was left at, and what the law has the bank pay, are offered.
  const view = useLoad(
    async () =>
      only === null ? null : call<ChequeView>("cheques.view", { id: only }),
    [only]
  );
  const places = useLoad(
    () =>
      call<readonly { id: string; name: string; kind: string }[]>(
        "billing.places",
        { currency }
      ),
    [currency]
  );
  const kinds: readonly string[] = step?.accountKinds ?? [];
  const offered = (places.data ?? []).filter(({ kind }) =>
    kinds.includes(kind)
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const [account, setAccount] = useState<AccountRow | null>(null);
  const [date, setDate] = useState(todayIso());
  const [fee, setFee] = useState<number | null>(null);
  const [rate, setRate] = useState<number | null>(null);
  const [bankNote, setBankNote] = useState("");
  const [paidByBank, setPaidByBank] = useState<number | null | undefined>();
  const [note, setNote] = useState("");
  const [failure, setFailure] = useState<unknown>(null);
  const [isTouched, setTouched] = useState(false);
  const left = view.data?.cheque.locationAccountId;
  const place =
    offered.find(({ id }) => id === chosen) ??
    offered.find(({ id }) => id === left) ??
    offered[0];
  const isDishonoured = to === "bounced" && first?.kind === "cheque";
  const liability =
    paidByBank === undefined ? (view.data?.bankLiability ?? null) : paidByBank;
  const asksRate = isForeign && step !== undefined && step.money !== null;
  const missing: Errors = {
    place:
      step?.needs === "account" && places.data !== null && place === undefined
        ? `${currency} cinsinden bir ${kinds.includes("cash") ? "kasa ya da banka" : "banka"} açın.`
        : undefined,
    account:
      step?.needs === "party" && account === null
        ? `${term("account")} seçin.`
        : undefined,
    rate: asksRate && rate === null ? "Kuru yazın." : undefined,
    bank_note:
      isDishonoured && bankNote.trim() === ""
        ? "Bankanın çeke yazdığı şerhi yazın."
        : undefined,
    bank_liability:
      isDishonoured && liability === null
        ? "Bankanın ödediği tutarı yazın; ödemediyse 0 yazın."
        : undefined,
  };
  const errorOf = (field: string): { error?: string } =>
    errorIn(isTouched ? missing : {}, failure, field);
  const isNamed = [
    "place",
    "account",
    "rate",
    "bank_note",
    "bank_liability",
    "date",
    "fee",
  ].some((field) => fieldError(failure, field) !== undefined);
  const placeLabel =
    step?.money === "out"
      ? "Nereden ödendi"
      : step?.money === "in"
        ? "Nereye alındı"
        : "Hangi bankaya";
  return {
    reads: [view, places],
    isDirty:
      chosen !== null ||
      account !== null ||
      fee !== null ||
      note !== "" ||
      bankNote !== "",
    error: failure === null || isNamed ? undefined : sayError(failure),
    check: () => {
      setTouched(true);
      return Object.values(missing).find((text) => text !== undefined) ?? null;
    },
    run: async () => {
      setFailure(null);
      try {
        const { bordro } = await call<{ readonly bordro: string }>(
          "cheques.move",
          {
            ids: cheques.map(({ id }) => id),
            to,
            date,
            place: step?.needs === "account" ? (place?.id ?? null) : null,
            account: step?.needs === "party" ? (account?.id ?? null) : null,
            fee: step?.fee === true && fee !== 0 ? fee : null,
            rate: asksRate ? rate : null,
            bank_note: isDishonoured ? bankNote.trim() : null,
            bank_liability: isDishonoured ? liability : null,
            note: note.trim(),
          }
        );
        toast.success(
          cheques.length === 1
            ? "Çek ya da senet işlendi."
            : `${String(cheques.length)} çek ve senet işlendi.`,
          {
            action: {
              label: "Bordro yazdır",
              onClick: () =>
                void print({ output: OUTPUT.bordro, record: bordro }),
            },
          }
        );
      } catch (error) {
        setFailure(error);
        throw error;
      }
    },
    content: (
      <FormGrid>
        <FormGridItem span={12}>
          <ReadOnlyValue
            label={
              cheques.length === 1
                ? "Tutar"
                : `${String(cheques.length)} evrakın toplamı`
            }
            value={moneyText(
              cheques.reduce((sum, { amount }) => sum + amount, 0),
              currency
            )}
          />
        </FormGridItem>
        {step?.needs === "account" ? (
          <FormGridItem span={6}>
            <Field label={placeLabel} isRequired {...errorOf("place")}>
              {(field) => (
                <Select
                  {...field}
                  label={placeLabel}
                  value={place?.id ?? ""}
                  onChange={setChosen}
                  options={offered.map(({ id, name }) => ({
                    value: id,
                    label: name,
                  }))}
                />
              )}
            </Field>
          </FormGridItem>
        ) : null}
        {step?.needs === "party" ? (
          <FormGridItem span={12}>
            <AccountField
              label="Kime ciro edildi"
              value={account}
              onChange={setAccount}
              error={errorOf("account").error}
            />
          </FormGridItem>
        ) : null}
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
        {isDishonoured ? (
          <>
            <FormGridItem span={12}>
              <TextField
                label="Bankanın şerhi"
                hint="Çekin arkasına yazılan karşılıksızdır yazısı."
                isRequired
                isFirst
                maxLength={200}
                value={bankNote}
                onChange={setBankNote}
                {...errorOf("bank_note")}
              />
            </FormGridItem>
            <FormGridItem span={6}>
              <Field
                label="Bankanın sorumlu olduğu tutar"
                hint="Yasal tutar önerilir; şerhte yazanı girin."
                isRequired
                {...errorOf("bank_liability")}
              >
                {(field) => (
                  <MoneyInput
                    {...field}
                    minorDigits={2}
                    currency={isForeign ? currency : "TL"}
                    value={liability}
                    onChange={setPaidByBank}
                  />
                )}
              </Field>
            </FormGridItem>
          </>
        ) : null}
        {step?.fee === true ? (
          <FormGridItem span={6}>
            <Field label="Banka masrafı" {...errorOf("fee")}>
              {(field) => (
                <MoneyInput
                  {...field}
                  minorDigits={2}
                  currency={isForeign ? currency : "TL"}
                  value={fee}
                  onChange={setFee}
                />
              )}
            </Field>
          </FormGridItem>
        ) : null}
        {asksRate ? (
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
        <FormGridItem span={12}>
          <TextField
            label="Not"
            maxLength={300}
            value={note}
            onChange={setNote}
          />
        </FormGridItem>
      </FormGrid>
    ),
  };
};

type ChequeMoveDialogProps = {
  /** All of them stand at one step and are in one currency. */
  readonly cheques: readonly (Moved & Pick<ChequeRow, "number">)[];
  readonly to: ChequeStatus;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** One step the cheques take together: where they go, when, and what the step asks. */
const ChequeMoveDialog: FC<ChequeMoveDialogProps> = ({
  cheques,
  to,
  onClose,
  onSaved,
}) => {
  const { say } = useBooks();
  const { check, content, error, isDirty, reads, run } = useMoveForm(
    cheques,
    to
  );
  const [isSaving, setSaving] = useState(false);
  const [first] = cheques;
  const what =
    cheques.length === 1 && first !== undefined
      ? `${kindOfCheque(first.kind)} ${first.number}`
      : `${String(cheques.length)} evrak`;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${say(MOVES[to])} · ${what}`}
      submitLabel={say(MOVES[to])}
      onSubmit={async () => {
        if (check() !== null) return;
        setSaving(true);
        try {
          await run();
          onSaved();
          onClose();
        } catch {
          // The form shows the refusal at its field or above its buttons.
        } finally {
          setSaving(false);
        }
      }}
      isSubmitting={isSaving}
      isDirty={isDirty}
      error={error}
      reads={reads}
      testId="cheque-move"
    >
      {content}
    </WriteFormDialog>
  );
};

type TakeBackChequeDialogProps = {
  readonly view: ChequeView;
  readonly onClose: () => void;
  /** Whether the cheque is still there: taking its entry back removes it. */
  readonly onDone: (isLeft: boolean) => void;
};

/** Takes the last step back, with the money and the cari's line it wrote. */
const TakeBackChequeDialog: FC<TakeBackChequeDialogProps> = ({
  view,
  onClose,
  onDone,
}) => {
  const { call, say } = useBooks();
  const { cheque, events } = view;
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState<unknown>(null);
  const [isSaving, setSaving] = useState(false);
  const last = events.findLast(
    ({ isReversal, isTakenBack }) => !isReversal && !isTakenBack
  );
  const isEntry =
    events.filter(({ isReversal, isTakenBack }) => !isReversal && !isTakenBack)
      .length === 1;
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Son adımı geri al"
      submitLabel="Geri al"
      onSubmit={async () => {
        setSaving(true);
        setFailure(null);
        try {
          const { status } = await call<{ readonly status: string | null }>(
            "cheques.takeBack",
            { id: cheque.id, reason: reason.trim() }
          );
          toast.success(
            status === null ? "Kayıt geri alındı." : "Son adım geri alındı."
          );
          onDone(status !== null);
        } catch (error) {
          setFailure(error);
        } finally {
          setSaving(false);
        }
      }}
      isSubmitting={isSaving}
      isDirty={reason !== ""}
      error={failure === null ? undefined : sayError(failure)}
      testId="cheque-take-back"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <ReadOnlyValue
            label="Geri alınacak"
            value={
              isEntry
                ? `Evrakın girişi (${formatDate(last?.date ?? cheque.dueDate)}); kayıt listeden kalkar.`
                : say(
                    `${MOVES[last?.status ?? cheque.status]} (${formatDate(last?.date ?? cheque.dueDate)}); para ve cari hareketi de geri alınır.`
                  )
            }
          />
        </FormGridItem>
        <FormGridItem span={12}>
          <TextField
            label="Neden"
            isFirst
            maxLength={300}
            value={reason}
            onChange={setReason}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { ChequeView };
export { ChequeEntryDialog, ChequeMoveDialog, TakeBackChequeDialog };
