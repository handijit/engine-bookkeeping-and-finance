import { useLoad } from "@handijitcom/app-kit/program-react";
import { TableCard } from "@handijitcom/app-kit/react";
import { OUTPUT } from "@handijitcom/engine-bookkeeping-and-finance";
import {
  Button,
  DataTable,
  DateRange,
  formatDate,
  RecordLink,
  UIVariant,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { balanceText, moneyText, useBooks } from "../kit";

/** A row of the statement (`party.account.statement`): what it is of, and what was owed after. */
type StatementLine = {
  readonly id: string;
  readonly date: string;
  readonly document: string;
  readonly documentId: string;
  readonly label: string;
  readonly debit: number;
  readonly credit: number;
  readonly balance: number;
};
type Statement = {
  readonly opening: number;
  readonly closing: number;
  readonly debitTotal: number;
  readonly creditTotal: number;
  readonly rows: readonly StatementLine[];
};

type StatementCardProps = {
  readonly account: { readonly id: string; readonly currency: string };
  readonly today: string;
  readonly revision: number;
  readonly onOpen: (line: StatementLine) => void;
};

/** Hesap dökümü: every line of the account between two days, in the account's own currency. */
const StatementCard: FC<StatementCardProps> = ({
  account: { id, currency },
  today,
  revision,
  onOpen,
}) => {
  const { call, excel, print } = useBooks();
  const [range, setRange] = useState({
    start: `${today.slice(0, 4)}-01-01`,
    end: today,
  });
  const params = {
    ...(range.start === "" ? {} : { from: range.start }),
    ...(range.end === "" ? {} : { to: range.end }),
  };
  const load = useLoad(
    () =>
      call<Statement>("party.account.statement", { account: id, ...params }),
    [id, range, revision]
  );
  const output = { output: OUTPUT.statement, record: id, params };
  const statement = load.data;
  return (
    <TableCard
      title="Hesap dökümü"
      testId="account-statement"
      toolbar={
        <>
          <DateRange
            value={range}
            onChange={setRange}
            startLabel="İlk gün"
            endLabel="Son gün"
          />
          <Button
            variant={UIVariant.SECONDARY}
            onClick={() => void print(output)}
          >
            Hesap dökümünü yazdır
          </Button>
          <Button
            variant={UIVariant.SECONDARY}
            onClick={() => void excel(output)}
          >
            Excel&apos;e aktar
          </Button>
        </>
      }
      {...(statement === null
        ? {}
        : {
            footer: `Dönem borcu ${moneyText(statement.debitTotal, currency)} · Dönem alacağı ${moneyText(statement.creditTotal, currency)} · Dönem sonu ${balanceText(statement.closing, currency)}`,
          })}
    >
      <DataTable<StatementLine>
        label="Hesap dökümü"
        rows={
          statement === null
            ? []
            : statement.opening === 0
              ? statement.rows
              : [
                  {
                    id: "carried",
                    date: range.start,
                    document: "carried",
                    documentId: "",
                    label: "Önceki dönemden devreden",
                    debit: 0,
                    credit: 0,
                    balance: statement.opening,
                  },
                  ...statement.rows,
                ]
        }
        isVirtualized={(statement?.rows.length ?? 0) > 200}
        isLoading={load.isLoading && statement === null}
        error={load.error}
        emptyMessage="Bu tarihler arasında hareket yok."
        getRowKey={(row) => row.id}
        onRowActivate={(row) => {
          if (row.document !== "carried") onOpen(row);
        }}
        columns={[
          {
            key: "date",
            label: "Tarih",
            isAlwaysVisible: true,
            render: (row) => formatDate(row.date),
          },
          {
            key: "label",
            label: "Açıklama",
            isAlwaysVisible: true,
            render: (row) =>
              row.document === "carried" ? (
                row.label
              ) : (
                <RecordLink onOpen={() => onOpen(row)}>{row.label}</RecordLink>
              ),
          },
          {
            key: "debit",
            label: "Borç",
            isNumeric: true,
            render: (row) =>
              row.debit === 0 ? "" : moneyText(row.debit, currency),
          },
          {
            key: "credit",
            label: "Alacak",
            isNumeric: true,
            render: (row) =>
              row.credit === 0 ? "" : moneyText(row.credit, currency),
          },
          {
            key: "balance",
            label: "Kalan borç",
            isNumeric: true,
            isAlwaysVisible: true,
            render: (row) => balanceText(row.balance, currency),
          },
        ]}
      />
    </TableCard>
  );
};

export type { StatementLine };
export { StatementCard };
