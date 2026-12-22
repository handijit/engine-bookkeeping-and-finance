import { todayIso } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  sayError,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  TableCard,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { TaskPanel } from "@handijitcom/domain-reminder/react";
import {
  Button,
  DataTable,
  EmptyState,
  Field,
  formatDate,
  formatDateTime,
  StatusBadge,
  Textarea,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import { useMemo, useState } from "react";
import type { FC } from "react";

import { moneyText, useAct, useBooks, useList, useRevision } from "../kit";

type Promised = {
  readonly id: string;
  readonly version: number;
  readonly promised_on: string;
  readonly amount: number | null;
  readonly note: string | null;
  readonly currency: string;
  readonly paid: number;
  readonly status: "pending" | "kept" | "broken";
};
type Note = {
  readonly id: string;
  readonly version: number;
  readonly text: string;
  readonly createdAt: string;
};

const STATUSES: Readonly<
  Record<Promised["status"], { label: string; tone: StatusTone }>
> = {
  pending: { label: "Bekliyor", tone: "warning" },
  kept: { label: "Tutuldu", tone: "success" },
  broken: { label: "Tutulmadı", tone: "danger" },
};

type TasksProps = {
  readonly account?: string;
  readonly revision?: number;
  /** Opens the cari a task is about, in the company's whole list. */
  readonly onOpen?: (account: string) => void;
};

/** Görevler: the tasks of one cari, or of the whole company. */
const Tasks: FC<TasksProps> = ({ account, revision = 0, onOpen }) => {
  const { call } = useBooks();
  const api = useMemo(
    () => ({
      listTasks: (query: object) => call<never>("reminders.task.list", query),
      addTask: (input: object) => call("reminders.task.add", input),
      completeTask: (id: string, version: number, resultNote?: string) =>
        call("reminders.task.complete", {
          id,
          version,
          note: resultNote ?? "",
        }),
      cancelTask: (id: string, version: number, resultNote?: string) =>
        call("reminders.task.cancel", {
          id,
          version,
          note: resultNote ?? "",
        }),
      reopenTask: (id: string, version: number) =>
        call("reminders.task.reopen", { id, version }),
    }),
    [call]
  );
  return (
    <TaskPanel
      api={api}
      refreshKey={revision}
      {...(onOpen === undefined
        ? {}
        : {
            onOpen: ({ target }) => {
              if (target !== null) onOpen(target.id);
            },
          })}
      {...(account === undefined
        ? {}
        : { target: { type: "party.account", id: account } })}
    />
  );
};

type NoteDialogProps = {
  readonly account: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

const NoteDialog: FC<NoteDialogProps> = ({ account, onClose, onSaved }) => {
  const { call } = useBooks();
  const [text, setText] = useState("");
  const [isTouched, setTouched] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async (): Promise<void> => {
    setTouched(true);
    if (text.trim() === "") return;
    setSaving(true);
    try {
      await call("party.note.add", { account, text: text.trim() });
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
      title="Yeni not"
      submitLabel="Kaydet"
      onSubmit={save}
      isSubmitting={isSaving}
      isDirty={text !== ""}
      error={problem ?? undefined}
    >
      <Field
        label="Not"
        isRequired
        {...(isTouched && text.trim() === "" ? { error: "Notu yazın." } : {})}
      >
        {(field) => (
          <Textarea
            {...field}
            rows={4}
            maxLength={2_000}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        )}
      </Field>
    </WriteFormDialog>
  );
};

type NotesTabProps = {
  readonly account: { readonly id: string; readonly name: string };
  readonly revision: number;
  readonly onChanged: () => void;
};

/** Notlar ve söz: the payment promises, the tasks and the notes of a cari. */
const NotesTab: FC<NotesTabProps> = ({ account, revision, onChanged }) => {
  const { call, has } = useBooks();
  const act = useAct();
  const [round, reload] = useRevision();
  const [dialog, setDialog] = useState<"promise" | "note" | null>(null);
  const promises = useList<Promised>(
    "party.promise:list",
    { filters: { account: [account.id] } },
    revision + round
  );
  const notes = useLoad(
    () => call<readonly Note[]>("party.account.notes", { account: account.id }),
    [account.id, revision, round]
  );
  const done = (): void => {
    setDialog(null);
    reload();
    onChanged();
  };
  const rows = promises.data?.rows ?? [];
  return (
    <>
      <TableCard
        title="Ödeme sözleri"
        toolbar={
          <WriteButton
            variant={UIVariant.SECONDARY}
            onClick={() => setDialog("promise")}
          >
            Ödeme sözü ekle
          </WriteButton>
        }
      >
        {rows.length === 0 && !promises.isLoading ? (
          <EmptyState
            title="Ödeme sözü yok."
            description="Söz verilen gün gelince Bugün ekranında görev olarak hatırlatılır."
          />
        ) : (
          <DataTable<Promised>
            label="Ödeme sözleri"
            rows={rows}
            isLoading={promises.isLoading && promises.data === null}
            error={promises.error}
            getRowKey={(row) => row.id}
            columns={[
              {
                key: "day",
                label: "Söz tarihi",
                isAlwaysVisible: true,
                render: (row) => formatDate(row.promised_on),
              },
              {
                key: "amount",
                label: "Tutar",
                isMoney: true,
                render: (row) => moneyText(row.amount, row.currency),
              },
              {
                key: "paid",
                label: "Ödenen",
                isMoney: true,
                render: (row) => moneyText(row.paid, row.currency),
              },
              {
                key: "status",
                label: "Durum",
                render: (row) => (
                  <StatusBadge tone={STATUSES[row.status].tone}>
                    {STATUSES[row.status].label}
                  </StatusBadge>
                ),
              },
              {
                key: "note",
                label: "Not",
                render: (row) => row.note ?? "–",
              },
              {
                key: "remove",
                srLabel: "İşlemler",
                align: "end",
                isAlwaysVisible: true,
                render: (row) => (
                  <WriteButton
                    variant={UIVariant.GHOST}
                    size={UISize.SMALL}
                    onClick={() =>
                      void act(
                        "party.promise:remove",
                        { id: row.id, version: row.version },
                        "Ödeme sözü silindi."
                      ).then(done)
                    }
                  >
                    Sil
                  </WriteButton>
                ),
              },
            ]}
          />
        )}
      </TableCard>
      {has("reminders") ? (
        <ContentCard title="Görevler">
          <Tasks account={account.id} revision={revision + round} />
        </ContentCard>
      ) : null}
      <ContentCard
        title="Notlar"
        actions={
          <WriteButton
            variant={UIVariant.SECONDARY}
            onClick={() => setDialog("note")}
          >
            Not ekle
          </WriteButton>
        }
      >
        {(notes.data ?? []).length === 0 ? (
          <EmptyState
            title="Not yok."
            description="Görüşmede konuşulanı buraya yazın."
          />
        ) : (
          <DataTable<Note>
            label="Notlar"
            rows={notes.data ?? []}
            getRowKey={(row) => row.id}
            columns={[
              {
                key: "text",
                label: "Not",
                isAlwaysVisible: true,
                render: (row) => row.text,
              },
              {
                key: "at",
                label: "Yazıldığı zaman",
                render: (row) => formatDateTime(row.createdAt),
              },
              {
                key: "remove",
                srLabel: "İşlemler",
                align: "end",
                isAlwaysVisible: true,
                render: (row) => (
                  <Button
                    variant={UIVariant.GHOST}
                    size={UISize.SMALL}
                    onClick={() =>
                      void act(
                        "party.note.remove",
                        { id: row.id, version: row.version },
                        "Not silindi."
                      ).then(done)
                    }
                  >
                    Sil
                  </Button>
                ),
              },
            ]}
          />
        )}
      </ContentCard>
      {dialog === "promise" ? (
        <ProgramRecordDialog
          record="promise"
          title={`Ödeme sözü · ${account.name}`}
          fields={["promised_on", "amount", "note"]}
          initial={{ account: account.id, promised_on: todayIso() }}
          onClose={() => setDialog(null)}
          onSaved={done}
        />
      ) : null}
      {dialog === "note" ? (
        <NoteDialog
          account={account.id}
          onClose={() => setDialog(null)}
          onSaved={done}
        />
      ) : null}
    </>
  );
};

export { NotesTab, Tasks };
