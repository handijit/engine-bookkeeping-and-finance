import { todayIso } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  sayError,
} from "@handijitcom/app-kit/program-react";
import {
  TableCard,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { OUTPUT } from "@handijitcom/engine-bookkeeping-and-finance";
import { currencyLabelOf } from "@handijitcom/tr-codes";
import {
  ConfirmDialog,
  DataTable,
  DateField,
  EmptyState,
  Field,
  formatDate,
  FormGrid,
  FormGridItem,
  Input,
  MoneyInput,
  SegmentedControl,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { balanceText, useAct, useBooks, useList, useRevision } from "../kit";
import { closedColumns, filledColumns } from "./cells";

type Letter = {
  readonly id: string;
  readonly version: number;
  readonly as_of: string;
  readonly balance: number;
  readonly currency: string;
  readonly response: "pending" | "agreed" | "disagreed";
  readonly response_amount: number | null;
  readonly response_on: string | null;
  readonly response_note: string | null;
};

const RESPONSES: Readonly<
  Record<Letter["response"], { label: string; tone: StatusTone }>
> = {
  pending: { label: "Yanıt bekleniyor", tone: "warning" },
  agreed: { label: "Mutabık", tone: "success" },
  disagreed: { label: "Mutabık değil", tone: "danger" },
};

type RespondDialogProps = {
  readonly letter: Letter;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

type Direction = "debit" | "credit";

/** What the other side answered: agreed, or the balance their books say. */
const RespondDialog: FC<RespondDialogProps> = ({
  letter,
  onClose,
  onSaved,
}) => {
  const { call } = useBooks();
  const [answer, setAnswer] = useState<"agreed" | "disagreed">("agreed");
  const [amount, setAmount] = useState<number | null>(null);
  const [direction, setDirection] = useState<Direction>(
    letter.balance < 0 ? "credit" : "debit"
  );
  const [on, setOn] = useState(todayIso());
  const [note, setNote] = useState("");
  const [isTouched, setTouched] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isMissing = answer === "disagreed" && amount === null;
  const save = async (): Promise<void> => {
    setTouched(true);
    if (isMissing) return;
    setSaving(true);
    setProblem(null);
    try {
      await call("party.letter.respond", {
        id: letter.id,
        version: letter.version,
        response: answer,
        amount:
          answer === "agreed" || amount === null
            ? null
            : direction === "debit"
              ? amount
              : -amount,
        on,
        note: note.trim(),
      });
      toast.success("Yanıt kaydedildi.");
      onSaved();
    } catch (error) {
      setProblem(sayError(error));
    } finally {
      setSaving(false);
    }
  };
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Mutabakat yanıtı"
      description={`${formatDate(letter.as_of)} tarihli mektup: ${balanceText(letter.balance, letter.currency)}`}
      submitLabel="Kaydet"
      onSubmit={save}
      isSubmitting={isSaving}
      isDirty={answer !== "agreed" || note !== ""}
      error={problem ?? undefined}
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Yanıt">
            {(field) => (
              <SegmentedControl<"agreed" | "disagreed">
                {...field}
                label="Yanıt"
                value={answer}
                onChange={setAnswer}
                options={[
                  { value: "agreed", label: "Mutabık" },
                  { value: "disagreed", label: "Mutabık değil" },
                ]}
              />
            )}
          </Field>
        </FormGridItem>
        {answer === "agreed" ? null : (
          <>
            <FormGridItem span={6}>
              <Field
                label="Bildirdiği bakiye"
                isRequired
                {...(isTouched && isMissing
                  ? { error: "Karşı tarafın bildirdiği bakiyeyi yazın." }
                  : {})}
              >
                {(field) => (
                  <MoneyInput
                    {...field}
                    minorDigits={2}
                    currency={currencyLabelOf(letter.currency)}
                    value={amount}
                    onChange={setAmount}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={6}>
              <Field label="Kim borçlu">
                {(field) => (
                  <SegmentedControl<Direction>
                    {...field}
                    label="Kim borçlu"
                    value={direction}
                    onChange={setDirection}
                    options={[
                      { value: "debit", label: "Onlar" },
                      { value: "credit", label: "Biz" },
                    ]}
                  />
                )}
              </Field>
            </FormGridItem>
          </>
        )}
        <FormGridItem span={6}>
          <Field label="Yanıt tarihi">
            {(field) => (
              <DateField
                {...field}
                value={on}
                min={letter.as_of}
                onChange={(event) => setOn(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Not">
            {(field) => (
              <Input
                {...field}
                maxLength={300}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

type LetterDialogProps = {
  readonly account: { readonly id: string; readonly name: string };
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** Mutabakat mektubu: the day asked about; the letter is written and shown to print. */
const LetterDialog: FC<LetterDialogProps> = ({ account, onClose, onSaved }) => {
  const { print } = useBooks();
  return (
    <ProgramRecordDialog
      record="letter"
      title={`Mutabakat mektubu · ${account.name}`}
      description="O günün sonundaki bakiye mektuba yazılır; yazılan mektup sonradan değişmez."
      fields={["as_of"]}
      initial={{ account: account.id, as_of: todayIso() }}
      submitLabel="Mektubu yaz"
      onClose={onClose}
      onSaved={(row) => {
        onSaved();
        void print({ output: OUTPUT.letter, record: row.id as string });
      }}
    />
  );
};

type LetterCardProps = {
  readonly account: { readonly id: string; readonly name: string };
  readonly revision: number;
  readonly onWrite: () => void;
};

/** The letters of a cari: each printed again as it was, answered, or taken away unanswered. */
const LetterCard: FC<LetterCardProps> = ({ account, revision, onWrite }) => {
  const { print } = useBooks();
  const act = useAct();
  const [round, reload] = useRevision();
  const [answering, setAnswering] = useState<Letter | null>(null);
  const [removing, setRemoving] = useState<Letter | null>(null);
  const list = useList<Letter>(
    "party.letter:list",
    { filters: { account: [account.id] } },
    revision + round
  );
  const rows = list.data?.rows ?? [];
  return (
    <>
      <TableCard
        title="Mutabakat mektupları"
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={onWrite}
          >
            Mutabakat mektubu yaz
          </WriteButton>
        }
      >
        {rows.length === 0 && !list.isLoading ? (
          <EmptyState
            title="Henüz mutabakat mektubu yok."
            description="Mektup, seçtiğiniz günün bakiyesini sorar; yanıtı burada saklanır."
          />
        ) : (
          <DataTable<Letter>
            label="Mutabakat mektupları"
            rows={rows}
            isLoading={list.isLoading && list.data === null}
            error={list.error}
            getRowKey={(row) => row.id}
            onRowActivate={(row) =>
              print({ output: OUTPUT.letter, record: row.id })
            }
            columns={closedColumns(
              "final",
              filledColumns(
                rows,
                ["response_amount", "response_note"],
                [
                  {
                    key: "as_of",
                    label: "Mutabakat tarihi",
                    isAlwaysVisible: true,
                    render: (row) => formatDate(row.as_of),
                  },
                  {
                    key: "balance",
                    label: "Kalan borç",
                    isNumeric: true,
                    render: (row) => balanceText(row.balance, row.currency),
                  },
                  {
                    key: "response",
                    label: "Yanıt",
                    render: (row) => (
                      <StatusBadge tone={RESPONSES[row.response].tone}>
                        {RESPONSES[row.response].label}
                      </StatusBadge>
                    ),
                  },
                  {
                    key: "response_amount",
                    label: "Bildirilen bakiye",
                    isNumeric: true,
                    render: (row) =>
                      row.response_amount === null
                        ? ""
                        : balanceText(row.response_amount, row.currency),
                  },
                  {
                    key: "response_note",
                    label: "Not",
                    render: (row) => row.response_note ?? "",
                  },
                  {
                    key: "actions",
                    srLabel: "İşlemler",
                    align: "end",
                    isAlwaysVisible: true,
                    render: (row) =>
                      row.response !== "pending" ? null : (
                        <>
                          <WriteButton
                            type="button"
                            variant={UIVariant.SECONDARY}
                            size={UISize.SMALL}
                            onClick={() => setAnswering(row)}
                          >
                            Yanıtı yaz
                          </WriteButton>{" "}
                          <WriteButton
                            type="button"
                            variant={UIVariant.GHOST}
                            size={UISize.SMALL}
                            onClick={() => setRemoving(row)}
                          >
                            Sil
                          </WriteButton>
                        </>
                      ),
                  },
                ]
              )
            )}
          />
        )}
      </TableCard>
      {answering === null ? null : (
        <RespondDialog
          letter={answering}
          onClose={() => setAnswering(null)}
          onSaved={() => {
            setAnswering(null);
            reload();
          }}
        />
      )}
      <ConfirmDialog
        isOpen={removing !== null}
        onClose={() => setRemoving(null)}
        kind="destructive"
        title="Mutabakat mektubu silinsin mi?"
        description="Yanıtı gelmemiş mektup kayıtlardan kaldırılır."
        confirmLabel="Mektubu sil"
        onConfirm={async () => {
          if (removing === null) return;
          const { id, version } = removing;
          setRemoving(null);
          if (
            await act("party.letter:remove", { id, version }, "Mektup silindi.")
          )
            reload();
        }}
      />
    </>
  );
};

export { LetterCard, LetterDialog };
