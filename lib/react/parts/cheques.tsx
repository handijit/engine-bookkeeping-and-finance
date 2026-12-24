import type {
  ChequeDirection,
  ChequeKind,
  ChequeStatus,
} from "@handijitcom/domain-treasury";
import { findTransition } from "@handijitcom/domain-treasury";
import {
  CHEQUE_KINDS,
  CHEQUE_STATES,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { formatDate, StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn, StatusTone } from "@handijitcom/ui";

import { moneyText } from "../kit";
import { closedColumns } from "./cells";

/** A cheque or note as Çek ve senet and a cari's page list it. */
type ChequeRow = {
  readonly id: string;
  readonly number: string;
  readonly kind: ChequeKind;
  readonly direction: ChequeDirection;
  readonly account: string | null;
  readonly party_name: string;
  readonly drawer: string;
  readonly bank: string;
  readonly due_date: string;
  readonly amount: number;
  readonly currency: string;
  readonly place: string;
  readonly status: ChequeStatus;
};

const TONES: Readonly<Record<ChequeStatus, StatusTone>> = {
  in_portfolio: "info",
  sent_for_collection: "warning",
  pledged: "warning",
  endorsed: "neutral",
  endorsement_returned: "warning",
  collected: "success",
  paid: "success",
  bounced: "danger",
  in_follow_up: "danger",
  returned: "neutral",
  issued: "warning",
  taken_back: "neutral",
};
const chequeState = (
  status: ChequeStatus
): { readonly label: string; readonly tone: StatusTone } => ({
  label: CHEQUE_STATES.find(({ value }) => value === status)?.label ?? "",
  tone: TONES[status],
});
const kindOfCheque = (kind: ChequeKind): string =>
  CHEQUE_KINDS.find(({ value }) => value === kind)?.label ?? "";

/** What a step is called on its button, by the state it brings the cheque to. */
const MOVES: Readonly<Record<ChequeStatus, string>> = {
  in_portfolio: "Portföye geri al",
  sent_for_collection: "Tahsile ver",
  pledged: "Teminata ver",
  endorsed: "Ciro et",
  endorsement_returned: "Cirodan geri geldi",
  collected: "Tahsil et",
  paid: "Ödendi",
  bounced: "Karşılıksız çıktı",
  in_follow_up: "Avukata ver",
  returned: "Cariye iade et",
  issued: "Ver",
  taken_back: "Cariden geri al",
};
/** The step most often taken next: the button of its row and of its page. */
const NEXT: Readonly<Partial<Record<ChequeStatus, ChequeStatus>>> = {
  in_portfolio: "sent_for_collection",
  sent_for_collection: "collected",
  pledged: "collected",
  endorsement_returned: "in_portfolio",
  in_follow_up: "collected",
  issued: "paid",
};
const nextOf = ({
  direction,
  status,
}: Pick<ChequeRow, "direction" | "status">): ChequeStatus | undefined =>
  status === "bounced"
    ? direction === "issued"
      ? "paid"
      : "collected"
    : NEXT[status];

/** The steps ticked cheques take together, each written into one bordro. */
const MANY_MOVES: readonly ChequeStatus[] = [
  "sent_for_collection",
  "endorsed",
  "pledged",
  "collected",
  "paid",
];
/** What the ticked cheques can do together: they stand at one step, in one currency. */
const sharedMoves = (
  cheques: readonly Pick<ChequeRow, "currency" | "direction" | "status">[]
): readonly ChequeStatus[] => {
  const [first] = cheques;
  if (
    first === undefined ||
    cheques.some(
      ({ currency, direction, status }) =>
        currency !== first.currency ||
        direction !== first.direction ||
        status !== first.status
    )
  )
    return [];
  return MANY_MOVES.filter(
    (to) => findTransition(first.direction, first.status, to) !== undefined
  );
};

/** The columns of a list of cheques; on a cari's own page its name is not repeated. */
const allColumns = (account: string | null): DataTableColumn<ChequeRow>[] => [
  {
    key: "due_date",
    label: "Vade",
    isAlwaysVisible: true,
    render: (row) => formatDate(row.due_date),
  },
  {
    key: "number",
    label: "Evrak",
    isAlwaysVisible: true,
    render: (row) => `${kindOfCheque(row.kind)} ${row.number}`,
  },
  ...(account === null
    ? []
    : [
        {
          key: "party",
          label: account,
          render: (row: ChequeRow) => row.party_name || "–",
        },
      ]),
  { key: "bank", label: "Banka", render: (row) => row.bank || "–" },
  { key: "place", label: "Nerede", render: (row) => row.place || "–" },
  {
    key: "status",
    label: "Durum",
    render: ({ status }) => {
      const { label, tone } = chequeState(status);
      return <StatusBadge tone={tone}>{label}</StatusBadge>;
    },
  },
  {
    key: "amount",
    label: "Tutar",
    isMoney: true,
    isAlwaysVisible: true,
    render: (row) => moneyText(row.amount, row.currency),
  },
];
/** `hidden`: the columns a list says already by what it holds. */
const chequeColumns = (
  account: string | null,
  hidden: readonly string[] = []
): DataTableColumn<ChequeRow>[] =>
  closedColumns("final", allColumns(account)).filter(
    ({ key }) => !hidden.includes(key as string)
  );

export type { ChequeRow };
export { chequeColumns, chequeState, kindOfCheque, MOVES, nextOf, sharedMoves };
