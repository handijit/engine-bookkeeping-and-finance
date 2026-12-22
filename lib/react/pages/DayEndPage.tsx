import { formatDay } from "@handijitcom/app-kit";
import {
  ListPage,
  useNavigation,
  useReadOnly,
} from "@handijitcom/app-kit/react";
import type { CashSession } from "@handijitcom/domain-treasury";
import { CashCloseWizard } from "@handijitcom/domain-treasury/react";
import type { CashCloseDay } from "@handijitcom/domain-treasury/react";
import { OUTPUT } from "@handijitcom/engine-bookkeeping-and-finance";
import { DataTable } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import {
  countText,
  MoreRows,
  moneyText,
  useBooks,
  useList,
  useRevision,
} from "../kit";
import type { Route } from "../routes";

type DayEnd = CashSession & {
  readonly name: string;
  readonly currency: string;
};

/** The tills counted by their notes, the gap explained, the day closed. */
const DayEndWizard: FC = () => {
  const { call, print, printMerged } = useBooks();
  const navigation = useNavigation<Route>();
  const report = (record: string) => ({ output: OUTPUT.cashClose, record });
  return (
    <CashCloseWizard
      port={{
        read: () => call<CashCloseDay>("treasury.session.read"),
        open: (accounts) => call("treasury.session.open", { accounts }),
        close: (counts) =>
          call("treasury.session.close", {
            counts: counts.map((count) => ({
              session: count.sessionId,
              counted: count.counted,
              breakdown: count.breakdown ?? null,
              note: count.note,
              handover: count.handoverAccountId,
            })),
          }),
        print: ([first, ...others]) =>
          others.length === 0
            ? print(report(first as string))
            : printMerged([first as string, ...others].map(report)),
      }}
      onDone={() => navigation.navigate({ view: "treasury" })}
    />
  );
};

/** The days closed before, each with its report to print again. */
const DayEndsPage: FC = () => {
  const { print } = useBooks();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const [revision] = useRevision();
  const list = useList<DayEnd>("treasury.session.list", {}, revision);
  const rows = (list.data?.rows ?? []).filter(
    ({ closingDate, name }) =>
      closingDate !== null &&
      `${formatDay(closingDate)} ${name}`
        .toLocaleLowerCase("tr-TR")
        .includes(search.trim().toLocaleLowerCase("tr-TR"))
  );
  return (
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
        count: countText(rows.length, rows.length, "gün"),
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
          void print({ output: OUTPUT.cashClose, record: row.id })
        }
        columns={[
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
          { key: "note", label: "Not", render: (row) => row.note ?? "–" },
        ]}
      />
    </ListPage>
  );
};

/** Gün sonu; while the program is read-only it shows the days closed before. */
const DayEndPage: FC = () =>
  useReadOnly() === null ? <DayEndWizard /> : <DayEndsPage />;

export { DayEndPage, DayEndsPage };
