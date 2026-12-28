import { formatPct } from "@handijitcom/app-kit";
import { sayError } from "@handijitcom/app-kit/program-react";
import { discountCell, useReadOnly } from "@handijitcom/app-kit/react";
import type { Kurus, Pct2 } from "@handijitcom/decimal";
import type { DocumentLine } from "@handijitcom/domain-commercial-document";
import {
  DEBT_TYPES,
  DISPATCH_TYPES,
  DOCUMENT_STATES,
  DOCUMENT_TYPES,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type {
  DocumentState,
  DocumentType,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { formatDate, formatPhone, StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn, StatusTone } from "@handijitcom/ui";

import { moneyText, useBooks } from "../kit";
import { closedColumns, filledColumns } from "./cells";

/** A document as Faturalar and a cari's page list it. */
type DocumentRow = {
  readonly id: string;
  readonly version: number;
  readonly number: string | null;
  readonly document_type: DocumentType;
  readonly date: string;
  readonly due_date: string | null;
  readonly account: string | null;
  readonly party_name: string | null;
  readonly currency: string;
  readonly payable: number;
  /** What was paid of its debt; null where it leaves none. */
  readonly paid: number | null;
  readonly open_amount: number;
  readonly state: DocumentState;
  readonly contents: string;
  /** What was taken off the whole of it; its rate when it was said as a share. */
  readonly discount: number | null;
  readonly discount_amount: Kurus | null;
  readonly discount_rate: Pct2 | null;
  readonly phone: string | null;
  readonly e_document_number: string | null;
  readonly note: string | null;
};

/** The state's colour by its meaning (program-docs ux/, section 2). */
const TONES: Readonly<Record<DocumentState, StatusTone>> = {
  draft: "warning",
  issued: "info",
  invoiced: "success",
  open: "warning",
  partial: "info",
  overdue: "danger",
  paid: "success",
  returned: "neutral",
  cancelled: "neutral",
};
const stateOf = (
  state: DocumentState
): { readonly label: string; readonly tone: StatusTone } => ({
  label: DOCUMENT_STATES.find(({ value }) => value === state)?.label ?? "",
  tone: TONES[state],
});
const typeLabel = (type: string): string =>
  DOCUMENT_TYPES.find(({ value }) => value === type)?.label ?? "";

/** What issuing a type is called on its button, and what its new document is. */
const TYPE_ACTIONS: Readonly<
  Record<DocumentType, { readonly create: string; readonly issue: string }>
> = {
  sales_invoice: { create: "Fatura kes", issue: "Faturayı kes" },
  purchase_invoice: { create: "Alış faturası gir", issue: "Faturayı kaydet" },
  sales_dispatch: { create: "İrsaliye kes", issue: "İrsaliyeyi kes" },
  purchase_dispatch: {
    create: "Alış irsaliyesi gir",
    issue: "İrsaliyeyi kaydet",
  },
  sales_return: { create: "Satış iadesi", issue: "İade faturasını kes" },
  purchase_return: { create: "Alış iadesi", issue: "İade faturasını kes" },
  freelance_receipt: {
    create: "Serbest meslek makbuzu kes",
    issue: "Makbuzu kes",
  },
  expense_voucher: { create: "Gider pusulası yaz", issue: "Pusulayı kes" },
  proforma: { create: "Proforma hazırla", issue: "Proformayı kes" },
};

/** The documents written from nothing, beside the sales invoice; a return starts at its invoice. */
const OTHER_NEW: readonly DocumentType[] = [
  "sales_dispatch",
  "purchase_dispatch",
  "freelance_receipt",
  "expense_voucher",
  "proforma",
];
/** The same of a program that keeps customers alone: nothing it buys with. */
const CUSTOMER_NEW: readonly DocumentType[] = [
  "sales_dispatch",
  "expense_voucher",
  "proforma",
];

const isDebt = (type: string): boolean => DEBT_TYPES.includes(type);
const isDispatch = (type: string): boolean => DISPATCH_TYPES.includes(type);

/**
 * The columns of a list of documents: whose, what for, how much, what is left; then the rest.
 * `account` heads whose each is, null on a cari's own page. What is taken off the whole of a draft
 * is written in its cell; `onChanged` reads the list again.
 */
const useDocumentColumns = (
  account: string | null,
  rows: readonly DocumentRow[],
  onChanged: () => void
): DataTableColumn<DocumentRow>[] => {
  const { call } = useBooks();
  const isWritable = useReadOnly() === null;
  const canDiscount = ({ state }: DocumentRow): boolean =>
    isWritable && state === "draft";
  return closedColumns(
    "final",
    filledColumns(
      rows,
      [
        "contents",
        // Empty, it is there to be written in.
        ...(rows.some(canDiscount) ? [] : (["discount"] as const)),
        "paid",
        "due_date",
        "phone",
        "e_document_number",
        "note",
      ],
      [
        ...(account === null
          ? []
          : [
              {
                key: "party_name",
                label: account,
                isAlwaysVisible: true,
                render: (row: DocumentRow) => row.party_name ?? "",
              },
            ]),
        { key: "contents", label: "Ne için", render: (row) => row.contents },
        {
          key: "discount",
          label: "İskonto",
          isMoney: true,
          edit: discountCell<DocumentRow>({
            canEdit: canDiscount,
            value: ({ discount_amount: amount, discount_rate: rate }) =>
              rate !== null ? { rate } : amount !== null ? { amount } : null,
            onSave: async ({ id }, discount) => {
              try {
                await call("billing.document.discount", { id, discount });
                onChanged();
                return null;
              } catch (error) {
                return sayError(error);
              }
            },
          }),
          render: (row) =>
            row.discount === null
              ? ""
              : `${moneyText(row.discount, row.currency)}${
                  row.discount_rate === null
                    ? ""
                    : ` (${formatPct(row.discount_rate)})`
                }`,
        },
        {
          key: "payable",
          label: "Tutar",
          isMoney: true,
          isAlwaysVisible: true,
          render: (row) => moneyText(row.payable, row.currency),
        },
        {
          key: "paid",
          label: "Ödenen",
          isMoney: true,
          render: (row) => (row.paid ? moneyText(row.paid, row.currency) : ""),
        },
        {
          key: "open_amount",
          label: "Kalan",
          isMoney: true,
          isAlwaysVisible: true,
          render: (row) =>
            row.open_amount === 0 || !isDebt(row.document_type) ? (
              ""
            ) : (
              <strong>{moneyText(row.open_amount, row.currency)}</strong>
            ),
        },
        {
          key: "state",
          label: "Durum",
          render: (row) => {
            const { label, tone } = stateOf(row.state);
            return <StatusBadge tone={tone}>{label}</StatusBadge>;
          },
        },
        {
          key: "document_type",
          label: "Tür",
          render: (row) => typeLabel(row.document_type),
        },
        {
          key: "number",
          label: "Belge no",
          isAlwaysVisible: true,
          render: (row) => row.number ?? "Taslak",
        },
        {
          key: "date",
          label: "Tarih",
          render: (row) => formatDate(row.date),
        },
        {
          key: "due_date",
          label: "Vade",
          render: (row) =>
            row.due_date === null || !isDebt(row.document_type)
              ? ""
              : formatDate(row.due_date),
        },
        {
          key: "phone",
          label: "Telefon",
          render: (row) => (row.phone === null ? "" : formatPhone(row.phone)),
        },
        {
          key: "e_document_number",
          label: "e-Belge no",
          render: (row) => row.e_document_number ?? "",
        },
        {
          key: "note",
          label: "Not",
          isWrapped: true,
          render: (row) => row.note ?? "",
        },
      ]
    )
  );
};

/** What a line comes to as its price is written: price × quantity less its own discount. */
const lineAmount = ({
  grossAmount,
  lineDiscount,
}: Pick<DocumentLine, "grossAmount" | "lineDiscount">): number =>
  grossAmount - lineDiscount;

export type { DocumentRow };
export {
  isDebt,
  isDispatch,
  lineAmount,
  CUSTOMER_NEW,
  OTHER_NEW,
  stateOf,
  TYPE_ACTIONS,
  typeLabel,
  useDocumentColumns,
};
