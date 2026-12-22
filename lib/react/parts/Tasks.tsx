import { todayIso } from "@handijitcom/app-kit";
import { sayError } from "@handijitcom/app-kit/program-react";
import {
  TableCard,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  Button,
  DataTable,
  DateField,
  EmptyState,
  Field,
  formatDate,
  FormGrid,
  FormGridItem,
  Input,
  SegmentedControl,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { MoreRows, useAct, useBooks, useList, useRevision } from "../kit";

type TaskRow = {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly dueDate: string | null;
  readonly target: { readonly id: string } | null;
};
type View = "open" | "done" | "cancelled";

const VIEWS: { value: View; label: string }[] = [
  { value: "open", label: "Açık" },
  { value: "done", label: "Tamamlandı" },
  { value: "cancelled", label: "İptal edildi" },
];

type TaskDialogProps = {
  readonly account: string | undefined;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

const TaskDialog: FC<TaskDialogProps> = ({ account, onClose, onSaved }) => {
  const { call } = useBooks();
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [isTouched, setTouched] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async (): Promise<void> => {
    setTouched(true);
    if (title.trim() === "") return;
    setSaving(true);
    try {
      await call("reminders.task.add", {
        title: title.trim(),
        dueDate: dueDate === "" ? null : dueDate,
        target:
          account === undefined ? null : { type: "party.account", id: account },
      });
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
      title="Yeni görev"
      submitLabel="Kaydet"
      onSubmit={save}
      isSubmitting={isSaving}
      isDirty={title !== "" || dueDate !== ""}
      error={problem ?? undefined}
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field
            label="Yapılacak iş"
            isRequired
            {...(isTouched && title.trim() === ""
              ? { error: "Yapılacak işi yazın." }
              : {})}
          >
            {(field) => (
              <Input
                {...field}
                maxLength={200}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Günü">
            {(field) => (
              <DateField
                {...field}
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

type TasksProps = {
  /** Only this cari's tasks; new ones are about it. */
  readonly account?: string;
  readonly revision?: number;
  /** Opens the cari a task is about, in the company's whole list. */
  readonly onOpen?: (account: string) => void;
};

/** Görevler: the tasks of one cari, or of the whole company. */
const Tasks: FC<TasksProps> = ({ account, revision = 0, onOpen }) => {
  const act = useAct();
  const [round, reload] = useRevision();
  const [view, setView] = useState<View>("open");
  const [isAdding, setAdding] = useState(false);
  const list = useList<TaskRow>(
    "reminders.task.list",
    {
      status: view,
      ...(account === undefined
        ? {}
        : { target: { type: "party.account", id: account } }),
    },
    revision + round
  );
  const rows = list.data?.rows ?? [];
  const today = todayIso();
  const change = (row: TaskRow, step: string, done: string): void =>
    void act(
      `reminders.task.${step}`,
      { id: row.id, version: row.version },
      done
    ).then(reload);
  return (
    <TableCard
      title="Görevler"
      toolbar={
        <>
          <SegmentedControl<View>
            label="Gösterilen görevler"
            options={VIEWS}
            value={view}
            onChange={setView}
            size="sm"
          />
          <WriteButton
            variant={UIVariant.SECONDARY}
            onClick={() => setAdding(true)}
          >
            Görev ekle
          </WriteButton>
        </>
      }
    >
      {rows.length === 0 && !list.isLoading && list.error === null ? (
        <EmptyState
          title="Görev yok."
          description="Günü gelen ödeme sözleri buraya kendiliğinden gelir."
        />
      ) : (
        <DataTable<TaskRow>
          label="Görevler"
          rows={rows}
          isLoading={list.isLoading && list.data === null}
          error={list.error}
          getRowKey={(row) => row.id}
          columns={[
            {
              key: "title",
              label: "Yapılacak iş",
              isAlwaysVisible: true,
              render: (row) => row.title,
            },
            {
              key: "due",
              label: "Günü",
              render: (row) =>
                row.dueDate === null ? (
                  "–"
                ) : view === "open" && row.dueDate <= today ? (
                  <StatusBadge
                    tone={row.dueDate < today ? "danger" : "warning"}
                  >
                    {formatDate(row.dueDate)}
                  </StatusBadge>
                ) : (
                  formatDate(row.dueDate)
                ),
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              align: "end",
              isAlwaysVisible: true,
              render: (row) => {
                const { target } = row;
                return (
                  <>
                    {onOpen !== undefined && target !== null ? (
                      <Button
                        variant={UIVariant.GHOST}
                        size={UISize.SMALL}
                        onClick={() => onOpen(target.id)}
                      >
                        Cariyi aç
                      </Button>
                    ) : null}
                    {view === "open" ? (
                      <>
                        <WriteButton
                          variant={UIVariant.GHOST}
                          size={UISize.SMALL}
                          onClick={() =>
                            change(row, "cancel", "Görev iptal edildi.")
                          }
                        >
                          İptal et
                        </WriteButton>
                        <WriteButton
                          variant={UIVariant.SECONDARY}
                          size={UISize.SMALL}
                          onClick={() =>
                            change(row, "complete", "Görev tamamlandı.")
                          }
                        >
                          Tamamla
                        </WriteButton>
                      </>
                    ) : (
                      <WriteButton
                        variant={UIVariant.GHOST}
                        size={UISize.SMALL}
                        onClick={() =>
                          change(row, "reopen", "Görev yeniden açıldı.")
                        }
                      >
                        Yeniden aç
                      </WriteButton>
                    )}
                  </>
                );
              },
            },
          ]}
        />
      )}
      <MoreRows list={list} />
      {isAdding ? (
        <TaskDialog
          account={account}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            reload();
          }}
        />
      ) : null}
    </TableCard>
  );
};

export { Tasks };
