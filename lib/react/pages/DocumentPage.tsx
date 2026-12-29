import {
  formatPct,
  formatPrice,
  formatQuantity,
  formatRate,
} from "@handijitcom/app-kit";
import {
  sayError,
  useLoad,
  useProgramClient,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  Reference,
  TableCard,
  useLanding,
  useNavigation,
  useTabTitle,
} from "@handijitcom/app-kit/react";
import type { RecordAction } from "@handijitcom/app-kit/react";
import {
  breakdownRows,
  dispatchNumberOf,
} from "@handijitcom/domain-commercial-document";
import type {
  CommercialDocument,
  DocumentLine,
} from "@handijitcom/domain-commercial-document";
import {
  DispatchNumberDialog,
  useCommercialDocumentTexts,
  useEDocument,
} from "@handijitcom/domain-commercial-document/react";
import {
  COLLECTED_TYPES,
  FORM_LAYOUT,
  outputOfDocument,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type {
  DocumentState,
  DocumentType,
} from "@handijitcom/engine-bookkeeping-and-finance";
import {
  DataTable,
  EmptyState,
  formatDate,
  FormGrid,
  FormGridItem,
  PromptDialog,
  ReadOnlyValue,
  toast,
  TotalsList,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import { useState } from "react";
import type { FC, ReactNode } from "react";

import { moneyText, useAct, useBooks, useRevision } from "../kit";
import type { AccountRow } from "../parts/AccountField";
import { isDebt, lineAmount, stateOf } from "../parts/documents";
import { CancelDocumentDialog } from "../parts/CancelDocumentDialog";
import { PaymentDialog } from "../parts/PaymentDialog";
import type { Route } from "../routes";
import { closedColumns } from "../parts/cells";

type Payment = {
  readonly id: string;
  readonly type: string;
  readonly date: string;
  readonly amount: number;
  readonly number: string | null;
};
/** A document as `billing.document.view` answers it. */
type DocumentView = {
  readonly document: CommercialDocument;
  readonly state: DocumentState;
  readonly number: string;
  readonly typeLabel: string;
  readonly openAmount: number;
  readonly dueDate: string | null;
  readonly nextType: DocumentType | null;
  readonly isReturnable: boolean;
  /** Cancelling it leaves its sale, with its plan, its payments and its goods, as it is. */
  readonly keepsSale: boolean;
  /** Its lines may start a new draft. */
  readonly isCopyable: boolean;
  readonly payments: readonly Payment[];
  /** The money that closed it, and the till or bank that is in; cancelling asks about it. */
  readonly paidMoney: number;
  /** What came of its debt in any way that is a payment. */
  readonly paid: number;
  readonly paidPlace: string | null;
  readonly links: readonly {
    readonly id: string;
    readonly label: string;
    readonly number: string;
  }[];
  readonly overLimitReason: string | null;
  /** The company's rate and each card's, by its variant; of a draft alone. */
  readonly vat: {
    readonly company: number;
    readonly cards: Readonly<Record<string, number>>;
  } | null;
};
type Dialog = "cancel" | "fix" | "dispatch-no" | "form-no" | "pay";

const CASH_MOVEMENT = "treasury.movement";
const DOCUMENT = "commercialdocument.document";
/** The documents that have an e-Fatura or e-Arşiv of their own. */
const E_DOCUMENT_TYPES: readonly string[] = ["sales_invoice", "sales_return"];

/** An issued document (RecordPage): its lines and totals, what was paid for it, what came of it. */
const DocumentPage: FC<{ readonly id: string }> = ({ id }) => {
  const { call, print, term } = useBooks();
  const act = useAct();
  const client = useProgramClient();
  const texts = useCommercialDocumentTexts();
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const [revision, reload] = useRevision();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const load = useLoad(async () => {
    const view = await call<DocumentView>("billing.document.view", { id });
    const { accountId } = view.document;
    const account =
      accountId === null
        ? null
        : await call<AccountRow>("party.account:get", accountId);
    return { view, account };
  }, [id, revision]);
  const view = load.data?.view ?? null;
  const account = load.data?.account ?? null;
  const type = view?.document.type ?? "";
  useTabTitle(
    view === null
      ? null
      : [`${view.typeLabel} ${view.number}`.trim(), account?.name]
          .filter(Boolean)
          .join(" · ")
  );
  const eDocument = useEDocument(
    view === null ||
      view.document.storedStatus !== "final" ||
      view.state === "cancelled" ||
      !E_DOCUMENT_TYPES.includes(type)
      ? null
      : ({ id, number: view.number } as never),
    {
      check: (of) => call("billing.invoice.eInvoice.check", { id: of }),
      portal: (of) => call("billing.invoice.eArchive.portal", { id: of }),
      saveFile: (of) =>
        client.outputs.saveFile({
          channel: "billing.invoice.eInvoice",
          input: { id: of },
        }),
      recordEDocument: (of, numbers) =>
        call("billing.invoice.eDocument", { id: of, ...numbers }),
    },
    reload,
    () => navigation.navigate({ view: "settings", section: "company" })
  );
  const back = {
    label: term("document.plural"),
    onClick: () => navigation.navigate({ view: "documents" }),
  };
  if (view === null)
    return (
      <RecordPage
        title={term("document")}
        back={back}
        tabs={[]}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
      />
    );
  const { document, dueDate, number, openAmount, payments, state } = view;
  const { currency } = document;
  const isLive = state !== "cancelled";
  const isOurs = COLLECTED_TYPES.includes(type);
  const isSalesDispatch = type === "sales_dispatch";
  const isOpen = isLive && isDebt(type) && openAmount > 0;
  const close = (): void => setDialog(null);
  const done = (): void => {
    close();
    reload();
  };
  const printIt = (layout?: string): Promise<void> =>
    print({
      output: outputOfDocument(type),
      record: id,
      ...(layout === undefined ? {} : { layout }),
    });
  /** Makes the draft a document leads to, and opens it. */
  const start = async (channel: string, input: unknown): Promise<void> => {
    try {
      const { id: draft } = await call<{ id: string }>(channel, input);
      land({ view: "document-edit", id: draft });
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  const invoiceIt = (): Promise<void> =>
    start("billing.document.convert", { ids: [id] });
  const nextStep =
    view.nextType !== null
      ? {
          label: "Faturala",
          onClick: invoiceIt,
          isWrite: true,
        }
      : isOpen && account !== null
        ? {
            label: isOurs ? "Tahsil et" : "Ödeme yap",
            onClick: () => setDialog("pay"),
            isWrite: true,
          }
        : undefined;
  const actions: RecordAction[] = [
    ...eDocument.save,
    ...eDocument.record,
    ...(type === "sales_invoice"
      ? [
          {
            id: "form",
            label: "Matbu forma bas",
            onSelect: () => printIt(FORM_LAYOUT),
          },
          {
            id: "form-no",
            label: "Matbu form no",
            onSelect: () => setDialog("form-no"),
            isWrite: true,
          },
        ]
      : []),
    ...(isSalesDispatch
      ? [
          {
            id: "dispatch-no",
            label: "İrsaliye numarası",
            onSelect: () => setDialog("dispatch-no"),
            isWrite: true,
          },
        ]
      : []),
    ...(view.isReturnable
      ? [
          {
            id: "return",
            label: "İadesini kes",
            onSelect: () => start("billing.invoice.return", { id }),
            isWrite: true,
          },
        ]
      : []),
    ...(isLive && view.isCopyable
      ? [
          {
            id: "fix",
            label: "İptal et ve düzelt",
            onSelect: () => setDialog("fix"),
            isWrite: true,
          },
        ]
      : []),
    ...(!isLive && view.isCopyable
      ? [
          {
            id: "again",
            label: "Aynısını yeniden yaz",
            onSelect: () => start("billing.document.copy", { id }),
            isWrite: true,
          },
        ]
      : []),
    ...(isLive
      ? [
          {
            id: "cancel",
            label: "İptal et",
            onSelect: () => setDialog("cancel"),
            isWrite: true,
          },
        ]
      : []),
  ];
  const lineColumns: DataTableColumn<DocumentLine>[] = [
    {
      key: "description",
      label: "Açıklama",
      isWrapped: true,
      isAlwaysVisible: true,
      render: (line) => line.description,
    },
    {
      key: "quantity",
      label: "Miktar",
      isNumeric: true,
      isAlwaysVisible: true,
      render: (line) =>
        [
          formatQuantity(line.quantity, 4),
          texts.print.units[line.unitCode ?? ""] ?? line.unitCode,
        ]
          .filter(Boolean)
          .join(" "),
    },
    {
      key: "price",
      label: `Birim fiyat (KDV ${document.pricesIncludeVat ? "dahil" : "hariç"})`,
      isNumeric: true,
      render: (line) => formatPrice(line.unitPrice),
    },
    ...(document.lines.some(({ discountRates }) => discountRates.length > 0)
      ? [
          {
            key: "discount",
            label: "İskonto",
            isNumeric: true,
            render: (line: DocumentLine) =>
              line.discountRates.map((rate) => formatPct(rate)).join(" + "),
          },
        ]
      : []),
    // VAT is only told at the end, by its rates (Tutar).
    {
      key: "total",
      label: document.pricesIncludeVat ? "Tutar (KDV dahil)" : "Tutar",
      isMoney: true,
      isAlwaysVisible: true,
      render: (line) => moneyText(lineAmount(line), currency),
    },
  ];
  const amount = (term_: string, value: number, isTotal = false) =>
    value === 0 && !isTotal
      ? []
      : [
          {
            term: term_,
            description: moneyText(value, currency),
            isTotal,
          },
        ];
  const { shipment } = document;
  const facts: readonly (readonly [string, ReactNode])[] = [
    ["Tarih", formatDate(document.date)],
    ...(isDebt(type)
      ? [["Vade", dueDate === null ? null : formatDate(dueDate)] as const]
      : []),
    ...(document.externalRef === null || number === document.number
      ? []
      : [["Kayıt no", document.number] as const]),
    ...(currency === "TRY" || document.rate === null
      ? []
      : [["Kur", formatRate(document.rate)] as const]),
    ...(isSalesDispatch
      ? [["İrsaliye numarası", dispatchNumberOf(document)] as const]
      : []),
    ...(document.formNumber === null || isSalesDispatch
      ? []
      : [["Matbu form no", document.formNumber] as const]),
    ...(shipment === null
      ? []
      : [
          ["Plaka", shipment.plate] as const,
          ["Sürücü", shipment.driverName] as const,
        ]),
    ...(view.overLimitReason === null
      ? []
      : [["Limit aşımının nedeni", view.overLimitReason] as const]),
    ["Not", document.note],
  ];
  const openPayment = ({ id: source, type: kind }: Payment): void => {
    if (kind === CASH_MOVEMENT)
      navigation.navigate({ view: "cash-movement", id: source });
    if (kind === DOCUMENT)
      navigation.navigate({ view: "document", id: source });
  };
  return (
    <>
      <RecordPage
        title={`${view.typeLabel} ${number}`}
        reference={number}
        status={stateOf(state)}
        meta={
          account === null ? (
            (document.party?.name ?? "")
          ) : (
            <Reference
              text={account.name}
              onOpen={() =>
                navigation.navigate({ view: "account", id: account.id })
              }
            />
          )
        }
        back={back}
        {...(nextStep === undefined ? {} : { nextStep })}
        secondaryActions={[
          { id: "print", label: "Yazdır", onSelect: () => printIt() },
        ]}
        actions={actions}
        error={load.error}
        onRetry={load.reload}
        testId="document"
        tabs={[
          {
            id: "summary",
            label: "Belge",
            frame: "cards",
            content: (
              <>
                <ContentCard title="Bilgiler">
                  <FormGrid>
                    {facts.map(([label, value]) =>
                      value === null || value === "" ? null : (
                        <FormGridItem key={label} span={4}>
                          <ReadOnlyValue label={label} value={value} />
                        </FormGridItem>
                      )
                    )}
                  </FormGrid>
                </ContentCard>
                <TableCard title="Satırlar">
                  <DataTable<DocumentLine>
                    label="Satırlar"
                    rows={[...document.lines]}
                    getRowKey={(line) => line.id}
                    columns={closedColumns("final", lineColumns)}
                  />
                </TableCard>
                {view.links.length === 0 ? null : (
                  <ContentCard title="Bağlı belgeler">
                    <FormGrid>
                      {view.links.map((link) => (
                        <FormGridItem key={link.id} span={4}>
                          <ReadOnlyValue
                            label={link.label}
                            value={
                              <Reference
                                text={link.number}
                                onOpen={() =>
                                  navigation.navigate({
                                    view: "document",
                                    id: link.id,
                                  })
                                }
                              />
                            }
                          />
                        </FormGridItem>
                      ))}
                    </FormGrid>
                  </ContentCard>
                )}
                {eDocument.card}
              </>
            ),
          },
          ...(isDebt(type)
            ? [
                {
                  id: "payments",
                  label: isOurs ? "Tahsilatlar" : "Ödemeler",
                  count: payments.length,
                  frame: "cards" as const,
                  content: (
                    <TableCard title={isOurs ? "Tahsilatlar" : "Ödemeler"}>
                      {payments.length === 0 ? (
                        <EmptyState
                          title={
                            isOurs ? "Henüz tahsilat yok." : "Henüz ödeme yok."
                          }
                          description="Bu belgeye sayılan para burada görünür."
                        />
                      ) : (
                        <DataTable<Payment>
                          label={isOurs ? "Tahsilatlar" : "Ödemeler"}
                          rows={[...payments]}
                          getRowKey={(row) => `${row.id}-${String(row.amount)}`}
                          onRowActivate={openPayment}
                          columns={closedColumns("log", [
                            {
                              key: "date",
                              label: "Tarih",
                              isAlwaysVisible: true,
                              render: (row) => formatDate(row.date),
                            },
                            {
                              key: "number",
                              label: "Belge no",
                              render: (row) => row.number ?? "",
                            },
                            {
                              key: "amount",
                              label: "Bu belgeye sayılan",
                              isMoney: true,
                              isAlwaysVisible: true,
                              render: (row) => moneyText(row.amount, currency),
                            },
                          ])}
                        />
                      )}
                    </TableCard>
                  ),
                },
              ]
            : []),
        ]}
        side={
          <ContentCard title="Tutar">
            <TotalsList
              items={[
                ...breakdownRows(document, texts).flatMap(
                  ({ amount: value, kind, label }) =>
                    amount(label, value, kind === "total")
                ),
                ...(isDebt(type) && isLive
                  ? [
                      ...amount("Ödenen", view.paid),
                      ...amount("Kalan", openAmount, true),
                    ]
                  : []),
              ]}
            />
          </ContentCard>
        }
      />
      {eDocument.dialog}
      {dialog === "pay" && account !== null ? (
        <PaymentDialog
          way={isOurs ? "in" : "out"}
          account={account}
          document={{ id, number, open: openAmount }}
          onClose={close}
          onSaved={reload}
        />
      ) : null}
      {dialog === "cancel" || dialog === "fix" ? (
        <CancelDocumentDialog
          id={id}
          number={number}
          currency={currency}
          isOurs={document.direction === "sales"}
          keepsSale={view.keepsSale}
          paid={view.paidMoney}
          paidPlace={view.paidPlace}
          isFixing={dialog === "fix"}
          onClose={close}
          onCancelled={(draft) => {
            if (draft === null) done();
            else {
              land({ view: "document-edit", id: draft });
              close();
            }
          }}
        />
      ) : null}
      {dialog === "dispatch-no" ? (
        <DispatchNumberDialog
          number={dispatchNumberOf(document)}
          onSave={(value) =>
            call("billing.dispatch.number", { id, number: value })
          }
          onClose={close}
          onSaved={done}
        />
      ) : null}
      {dialog === "form-no" ? (
        <PromptDialog
          isOpen
          onClose={close}
          title="Matbu form no"
          description="Belgeyi bastığınız formun üstündeki seri ve sıra numarası."
          label="Seri ve sıra no"
          defaultValue={document.formNumber ?? ""}
          maxLength={40}
          submitLabel="Kaydet"
          onSubmit={async (value) => {
            if (
              await act(
                "billing.invoice.formNo",
                { id, number: value === "" ? null : value },
                "Matbu form no kaydedildi."
              )
            )
              done();
          }}
        />
      ) : null}
    </>
  );
};

export type { DocumentView };
export { DocumentPage };
