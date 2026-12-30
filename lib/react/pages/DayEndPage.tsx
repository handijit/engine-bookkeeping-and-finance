import { formatDay } from "@handijitcom/app-kit";
import {
  ListPage,
  useLanding,
  useNavigation,
  useReadOnly,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { CashSession } from "@handijitcom/domain-treasury";
import { CashCloseWizard } from "@handijitcom/domain-treasury/react";
import type { CashCloseDay } from "@handijitcom/domain-treasury/react";
import { OUTPUT } from "@handijitcom/engine-bookkeeping-and-finance";
import { ConfirmDialog, DataTable, UISize, UIVariant } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import {
  countText,
  MoreRows,
  moneyText,
  useAct,
  useBooks,
  useList,
  useRevision,
  useSettled,
} from "../kit";
import type { Route } from "../routes";
import { closedColumns } from "../parts/cells";

type DayEnd = CashSession & {
  readonly name: string;
  readonly currency: string;
  /** The last closing of its till: the one that can be taken back. */
  readonly isLast: boolean;
};

/** The tills counted by their notes, the gap explained, the day closed. */
const DayEndWizard: FC = () => {
  const { call, print, printMerged } = useBooks();
  const land = useLanding<Route>();
  const report = (record: string) => ({ output: OUTPUT.cashClose, record });
  return (
    <CashCloseWizard
      port={{
        read: () => call<CashCloseDay>("treasury.session.read"),
        open: (accounts) => call("treasury.session.open", { accounts }),
        close: (counts, yes) =>
          call("treasury.session.close", {
            counts: counts.map((count) => ({
              session: count.sessionId,
              counted: count.counted,
              breakdown: count.breakdown ?? null,
              note: count.note,
              handover: count.handoverAccountId,
            })),
            ...yes,
          }),
        print: ([first, ...others]) =>
          others.length === 0
            ? print(report(first as string))
            : printMerged([first as string, ...others].map(report)),
      }}
      onDone={() => land({ view: "treasury" }, "replace")}
    />
  );
};

/** The days closed before, each with its report to print again. */
const DayEndsPage: FC = () => {
  const { print } = useBooks();
  const act = useAct();
  const [reopened, setReopened] = useState<DayEnd | null>(null);
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState("search", "");
  const [revision] = useRevision();
  const settled = useSettled(search).trim();
  const list = useList<DayEnd>(
    "treasury.session.list",
    { search: settled },
    revision
  );
  const rows = list.data?.rows ?? [];
  return (
    <>
      <ListPage
        title="Geçmiş gün sonları"
        primaryAction={{
          label: "Gün sonu yap",
          isWrite: true,
          onClick: () => navigation.navigate({ view: "day-end" }),
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Tarih ya da kasa adı",
        }}
        footer={{
          count: countText(list.data, "gün"),
          hint: <MoreRows list={list} />,
        }}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Henüz kapanmış gün yok.",
          description:
            "Akşam kasayı sayıp gün sonunu yaptığınızda tutanağı burada kalır.",
        }}
        testId="day-ends"
      >
        <DataTable<DayEnd>
          label="Geçmiş gün sonları"
          rows={rows}
          getRowKey={(row) => row.id}
          onRowActivate={(row) =>
            print({ output: OUTPUT.cashClose, record: row.id })
          }
          columns={closedColumns("final", [
            {
              key: "day",
              label: "Gün",
              isAlwaysVisible: true,
              render: (row) => formatDay(row.closingDate as string),
            },
            { key: "till", label: "Kasa", render: (row) => row.name },
            {
              key: "expected",
              label: "Olması gereken",
              isMoney: true,
              render: (row) => moneyText(row.expected, row.currency),
            },
            {
              key: "counted",
              label: "Sayılan",
              isMoney: true,
              render: (row) => moneyText(row.counted, row.currency),
            },
            {
              key: "difference",
              label: "Fark",
              isMoney: true,
              render: ({ currency, difference }) =>
                difference === null || difference === 0
                  ? "Yok"
                  : `${difference > 0 ? "Fazla" : "Eksik"} ${moneyText(Math.abs(difference), currency)}`,
            },
            ...(rows.some(({ note }) => note !== null && note !== "")
              ? [
                  {
                    key: "note",
                    label: "Not",
                    isWrapped: true,
                    render: (row: DayEnd) => row.note ?? "",
                  },
                ]
              : []),
            {
              key: "back",
              srLabel: "İşlemler",
              align: "end",
              isAlwaysVisible: true,
              render: (row) =>
                row.isLast ? (
                  <WriteButton
                    type="button"
                    size={UISize.SMALL}
                    variant={UIVariant.GHOST}
                    onClick={(event) => {
                      // The row itself prints the day.
                      event.stopPropagation();
                      setReopened(row);
                    }}
                  >
                    Gün sonunu geri al
                  </WriteButton>
                ) : null,
            },
          ])}
        />
      </ListPage>
      {reopened === null ? null : (
        <ConfirmDialog
          isOpen
          variant="neutral"
          title={`${reopened.name}: ${formatDay(reopened.closingDate as string)} gün sonu geri alınsın mı?`}
          description="Kasa o günden devam eder; sayım farkı ve devredilen para geri alınır. Bitince kasayı yeniden sayıp gün sonu yapın."
          confirmLabel="Gün sonunu geri al"
          onClose={() => setReopened(null)}
          onConfirm={async () => {
            await act(
              "treasury.session.reopen",
              { session: reopened.id },
              "Gün sonu geri alındı."
            );
            setReopened(null);
            list.reload();
          }}
        />
      )}
    </>
  );
};

/** Gün sonu; while the program is read-only it shows the days closed before. */
const DayEndPage: FC = () =>
  useReadOnly() === null ? <DayEndWizard /> : <DayEndsPage />;

export { DayEndPage, DayEndsPage };
