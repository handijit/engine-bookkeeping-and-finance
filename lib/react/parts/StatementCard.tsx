import { useLoad } from "@handijitcom/app-kit/program-react";
import { StatementTable } from "@handijitcom/app-kit/react";
import type { StatementRange, StatementRow } from "@handijitcom/app-kit/react";
import { OUTPUT } from "@handijitcom/engine-bookkeeping-and-finance";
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
  /** What a line opens, or null. */
  readonly onOpen: (line: StatementLine) => (() => void) | null;
};

const CARRIED = "Önceki dönemden devreden";

/** Hesap dökümü: every line of the account between two days, in the account's own currency. */
const StatementCard: FC<StatementCardProps> = ({
  account: { id, currency },
  today,
  revision,
  onOpen,
}) => {
  const { call, excel, print } = useBooks();
  const [range, setRange] = useState<StatementRange>({
    from: `${today.slice(0, 4)}-01-01`,
    to: today,
  });
  const params = {
    ...(range.from === "" ? {} : { from: range.from }),
    ...(range.to === "" ? {} : { to: range.to }),
  };
  const load = useLoad(
    () =>
      call<Statement>("party.account.statement", { account: id, ...params }),
    [id, range, revision]
  );
  const output = { output: OUTPUT.statement, record: id, params };
  const statement = load.data;
  const rows: StatementRow[] = (statement?.rows ?? []).map((line) => {
    const open = onOpen(line);
    return {
      id: line.id,
      date: line.date,
      document: {
        label: line.label,
        ...(open === null ? {} : { onOpen: open }),
      },
      debit: line.debit,
      credit: line.credit,
      balance: line.balance,
    };
  });
  if (statement !== null && statement.opening !== 0)
    rows.unshift({
      id: "carried",
      date: range.from,
      document: { label: CARRIED },
      debit: 0,
      credit: 0,
      balance: statement.opening,
    });
  return (
    <StatementTable
      testId="account-statement"
      rows={rows}
      range={range}
      onRangeChange={setRange}
      onPrint={() => void print(output)}
      onExport={() => void excel(output)}
      currency={currency}
      isLoading={load.isLoading && statement === null}
      error={load.error}
      onRetry={load.reload}
      emptyText="Bu tarihler arasında hareket yok."
      {...(statement === null
        ? {}
        : {
            footer: `Dönem borcu ${moneyText(statement.debitTotal, currency)} · Dönem alacağı ${moneyText(statement.creditTotal, currency)} · Dönem sonu ${balanceText(statement.closing, currency)}`,
          })}
    />
  );
};

export type { StatementLine };
export { StatementCard };
