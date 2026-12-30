import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import type { Load } from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  useNavigation,
  useTabState,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { OUTPUT } from "@handijitcom/engine-bookkeeping-and-finance";
import {
  ConfirmDialog,
  DataTable,
  DateField,
  Field,
  formatDate,
  Input,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { countText, moneyText, useAct, useBooks, useRevision } from "../kit";
import { AccountCodes } from "../parts/accounting";
import type { CodeLine } from "../parts/accounting";
import type { PeriodTab, Route } from "../routes";
import { monthLabel } from "./PeriodClosePage";
import { closedColumns } from "../parts/cells";

type Lock = {
  readonly lockedThrough: string;
  readonly reason: string;
  readonly version: number;
};

type LockDialogProps = {
  readonly lock: Lock | null;
  /** What the lock is read by: it may still be on its way as the dialog opens. */
  readonly load: Load<unknown>;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

const LockDialog: FC<LockDialogProps> = ({ load, lock, onClose, onSaved }) => {
  const { call } = useBooks();
  const [typed, setThrough] = useState<string | null>(null);
  const through = typed ?? lock?.lockedThrough ?? "";
  const [reason, setReason] = useState("");
  const [isTouched, setTouched] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async (): Promise<void> => {
    setTouched(true);
    if (through === "") return;
    setSaving(true);
    try {
      await call("settings.period.lock", {
        through,
        reason: reason.trim(),
        ...(lock === null ? {} : { version: lock.version }),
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
      title="Dönemi kilitle"
      description="Bu güne kadarki kayıtlar eklenemez ve silinemez."
      submitLabel="Kilitle"
      onSubmit={save}
      isSubmitting={isSaving}
      isDirty={through !== (lock?.lockedThrough ?? "") || reason !== ""}
      reads={[load]}
      error={problem ?? undefined}
    >
      <Field
        label="Son gün"
        isRequired
        {...(isTouched && through === "" ? { error: "Günü seçin." } : {})}
      >
        {(field) => (
          <DateField
            {...field}
            value={through}
            onChange={(event) => setThrough(event.target.value)}
          />
        )}
      </Field>
      <Field label="Not">
        {(field) => (
          <Input
            {...field}
            maxLength={200}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
    </WriteFormDialog>
  );
};

/** A month given to the accountant (`accountingExport.runs`). */
type Run = {
  readonly id: string;
  readonly period: string;
  readonly createdAt: string;
  readonly rowCount: number;
  readonly total: number;
};

/** Dönem kapanışı, at the head of Raporlar: the months given to the accountant, their lock and the codes. */
const PeriodPage: FC<{ readonly tab?: PeriodTab }> = ({ tab = "runs" }) => {
  const { call, excel, has, print } = useBooks();
  // A program that hands nothing to an accountant still locks its months.
  const canExport = has("accounting-export");
  const navigation = useNavigation<Route>();
  const act = useAct();
  const [revision, reload] = useRevision();
  const [isLocking, setLocking] = useState(false);
  const [isUnlocking, setUnlocking] = useState(false);
  const [search, setSearch] = useTabState("search", "");
  const load = useLoad(async () => {
    const [locks, runs, codes] = await Promise.all([
      call<readonly Lock[]>("settings.period.list"),
      canExport ? call<readonly Run[]>("accountingExport.runs") : [],
      canExport ? call<readonly CodeLine[]>("accountingExport.codes") : [],
    ]);
    return { lock: locks[0] ?? null, runs, codes };
  }, [revision]);
  const lock = load.data?.lock ?? null;
  const codes = load.data?.codes ?? [];
  const runs = load.data?.runs ?? [];
  const wanted = search.trim().toLocaleLowerCase("tr-TR");
  const rows = runs.filter(({ period }) =>
    monthLabel(period).toLocaleLowerCase("tr-TR").includes(wanted)
  );
  return (
    <>
      <ListPage
        title="Dönem kapanışı"
        subtitle={
          // The line keeps its place until the lock is read: what is under it, and a tour's frame, stand still.
          load.data === null
            ? "\u00a0"
            : lock === null
              ? "Kilitli dönem yok"
              : `${formatDate(lock.lockedThrough)} gününe kadar kilitli${lock.reason === "" ? "" : ` · ${lock.reason}`}`
        }
        {...(canExport
          ? {
              // The codes have their own "Kaydet"; a page has one primary.
              ...(tab === "runs"
                ? {
                    primaryAction: {
                      label: "Dönemi kapat ve aktar",
                      isWrite: true,
                      onClick: () =>
                        navigation.navigate({ view: "period-close" }),
                    },
                  }
                : {}),
              tabs: {
                items: [
                  { id: "runs", label: "Aktarımlar", count: runs.length },
                  { id: "codes", label: "Hesap kodları", count: codes.length },
                ],
                activeId: tab,
                onChange: (id: string) =>
                  navigation.replace({ view: "period", tab: id as PeriodTab }),
              },
            }
          : {
              primaryAction: {
                label: "Dönemi kilitle",
                isWrite: true,
                onClick: () => setLocking(true),
              },
            })}
        moreActions={[
          {
            id: "lock",
            label: lock === null ? "Dönemi kilitle" : "Kilit gününü değiştir",
            isWrite: true,
            onSelect: () => setLocking(true),
          },
          ...(lock === null
            ? []
            : [
                {
                  id: "unlock",
                  label: "Kilidi aç",
                  isWrite: true,
                  onSelect: () => setUnlocking(true),
                },
              ]),
        ]}
        {...(tab === "codes" && load.data !== null
          ? { panel: <AccountCodes lines={codes} onSaved={reload} /> }
          : {})}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ay ya da yıl",
        }}
        footer={{ count: countText({ rows, total: rows.length }, "aktarım") }}
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Henüz aktarılan ay yok.",
          description:
            "Ay bitince dönemi kapatın: kayıtlar kilitlenir, muhasebecinizin Excel dosyası hazırlanır.",
        }}
        testId="period"
      >
        <DataTable<Run>
          label="Aktarımlar"
          rows={rows}
          getRowKey={(row) => row.id}
          columns={closedColumns("log", [
            {
              key: "period",
              label: "Ay",
              isAlwaysVisible: true,
              render: (row) => monthLabel(row.period),
            },
            {
              key: "created",
              label: "Hazırlandığı gün",
              render: (row) => formatDate(row.createdAt),
            },
            {
              key: "rows",
              label: "Satır",
              align: "end",
              render: (row) => row.rowCount.toLocaleString("tr-TR"),
            },
            {
              key: "total",
              label: "Borç ve alacak toplamı",
              isMoney: true,
              render: (row) => moneyText(row.total),
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              align: "end",
              isAlwaysVisible: true,
              render: (row) => (
                <>
                  <WriteButton
                    isWrite={false}
                    type="button"
                    variant={UIVariant.GHOST}
                    size={UISize.SMALL}
                    onClick={() =>
                      excel({ output: OUTPUT.accounting, record: row.id })
                    }
                  >
                    Excel&apos;i kaydet
                  </WriteButton>
                  <WriteButton
                    isWrite={false}
                    type="button"
                    variant={UIVariant.GHOST}
                    size={UISize.SMALL}
                    onClick={() =>
                      print({ output: OUTPUT.accounting, record: row.id })
                    }
                  >
                    Özeti yazdır
                  </WriteButton>
                </>
              ),
            },
          ])}
        />
      </ListPage>
      {lock === null ? null : (
        <ConfirmDialog
          isOpen={isUnlocking}
          onClose={() => setUnlocking(false)}
          title="Kilit açılsın mı?"
          description={`${formatDate(lock.lockedThrough)} gününe kadarki kayıtlar yeniden eklenip silinebilir. Bu ayların dosyasını muhasebecinize verdiyseniz sonradan yazılanlar o dosyada olmaz.`}
          confirmLabel="Kilidi aç"
          onConfirm={async () => {
            setUnlocking(false);
            await act(
              "settings.period.unlock",
              { version: lock.version },
              "Dönem kilidi açıldı."
            );
            reload();
          }}
        />
      )}
      {isLocking ? (
        <LockDialog
          lock={lock}
          load={load}
          onClose={() => setLocking(false)}
          onSaved={() => {
            setLocking(false);
            reload();
          }}
        />
      ) : null}
    </>
  );
};

export { PeriodPage };
