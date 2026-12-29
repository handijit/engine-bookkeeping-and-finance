import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  Reference,
  TableCard,
  useLanding,
  useNavigation,
  useTabTitle,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import type { ChequeStatus } from "@handijitcom/domain-treasury";
import {
  CHEQUE_TARGET,
  OUTPUT,
} from "@handijitcom/engine-bookkeeping-and-finance";
import {
  DataTable,
  formatDate,
  FormGrid,
  FormGridItem,
  ReadOnlyValue,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC, ReactNode } from "react";

import { moneyText, useAttachmentApi, useBooks, useRevision } from "../kit";
import { ChequeMoveDialog, TakeBackChequeDialog } from "../parts/ChequeDialogs";
import type { ChequeView } from "../parts/ChequeDialogs";
import { chequeState, kindOfCheque, MOVES, nextOf } from "../parts/cheques";
import type { Route } from "../routes";
import { closedColumns } from "../parts/cells";

const PICTURES = [
  { value: "on", label: "Ön yüz" },
  { value: "arka", label: "Arka yüz" },
  { value: "diger", label: "Diğer" },
];

/** One cheque or note: where it is, every step it took, its pictures and its next step. */
const ChequePage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab = "summary",
}) => {
  const { call, has, print, say, term } = useBooks();
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const files = useAttachmentApi();
  const [revision, reload] = useRevision();
  const [moving, setMoving] = useState<ChequeStatus | null>(null);
  const [isTakingBack, setTakingBack] = useState(false);
  const load = useLoad(
    () => call<ChequeView>("cheques.view", { id }),
    [id, revision]
  );
  const view = load.data;
  useTabTitle(
    view === null
      ? null
      : [
          `${kindOfCheque(view.cheque.kind)} ${view.cheque.serialNo}`,
          view.cheque.partyName,
        ]
          .filter(Boolean)
          .join(" · ")
  );
  const back = {
    label: term("cheque.plural"),
    onClick: () => navigation.navigate({ view: "cheques" }),
  };
  if (view === null)
    return (
      <RecordPage
        title={term("cheque")}
        back={back}
        tabs={[]}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
      />
    );
  const { bankLiability, cheque, events, next, presentedUntil } = view;
  const { amount, currency, direction, kind, partyAccountId, status } = cheque;
  const state = chequeState(status);
  const isTaken = direction === "received";
  const first = nextOf({ direction, status });
  const last = events.at(-1);
  const facts: readonly (readonly [string, ReactNode])[] = [
    ["Tutar", moneyText(amount, currency)],
    ["Vade", formatDate(cheque.dueDate)],
    [
      isTaken ? "Kimden alındı" : "Kime verildi",
      partyAccountId === null ? (
        cheque.partyName
      ) : (
        <Reference
          key="party"
          text={cheque.partyName ?? term("account")}
          onOpen={() =>
            navigation.navigate({ view: "account", id: partyAccountId })
          }
        />
      ),
    ],
    ...(isTaken
      ? [
          [
            kind === "cheque" ? "Keşideci" : "Borçlu",
            cheque.drawerName ?? cheque.partyName,
          ] as const,
        ]
      : []),
    ...(kind === "cheque"
      ? [
          [
            "Banka",
            [cheque.bankName, cheque.branch].filter(Boolean).join(" · "),
          ] as const,
          [
            "En geç ibraz günü",
            presentedUntil === null ? null : formatDate(presentedUntil),
          ] as const,
        ]
      : []),
    ...(kind === "cheque" && isTaken && bankLiability !== null
      ? [
          [
            "Karşılıksızsa bankanın sorumluluğu",
            moneyText(bankLiability, currency),
          ] as const,
        ]
      : []),
    ["Not", cheque.note],
  ];
  return (
    <>
      <RecordPage
        title={`${kindOfCheque(kind)} ${cheque.serialNo}`}
        status={state}
        meta={[
          isTaken ? "Alınan" : "Verilen",
          cheque.partyName,
          moneyText(amount, currency),
          formatDate(cheque.dueDate),
        ]
          .filter(Boolean)
          .join(" · ")}
        back={back}
        {...(first === undefined
          ? {}
          : {
              nextStep: {
                label: say(MOVES[first]),
                onClick: () => setMoving(first),
                isWrite: true,
              },
            })}
        secondaryActions={[
          ...(kind === "cheque" && !isTaken
            ? [
                {
                  id: "leaf",
                  label: "Çek yaprağını yazdır",
                  onSelect: () => print({ output: OUTPUT.cheque, record: id }),
                },
              ]
            : []),
          ...(kind === "promissory_note"
            ? [
                {
                  id: "note",
                  label: "Senedi yazdır",
                  onSelect: () => print({ output: OUTPUT.note, record: id }),
                },
              ]
            : []),
        ]}
        actions={[
          ...next
            .filter((to) => to !== first)
            .map((to) => ({
              id: to,
              label: say(MOVES[to]),
              onSelect: () => setMoving(to),
              isWrite: true,
            })),
          {
            id: "take-back",
            label: "Son adımı geri al",
            onSelect: () => setTakingBack(true),
            isWrite: true,
          },
        ]}
        error={load.error}
        onRetry={load.reload}
        testId="cheque"
        activeTabId={tab}
        onTabChange={(to) =>
          navigation.replace({ view: "cheque", id, tab: to })
        }
        tabs={[
          {
            id: "summary",
            label: "Bilgiler",
            frame: "cards",
            content: (
              <ContentCard title={kindOfCheque(kind)}>
                <FormGrid>
                  {facts.map(([label, value]) => (
                    <FormGridItem key={label} span={4}>
                      <ReadOnlyValue label={label} value={value || "–"} />
                    </FormGridItem>
                  ))}
                </FormGrid>
              </ContentCard>
            ),
          },
          {
            id: "steps",
            label: "Geçmiş",
            frame: "cards",
            content: (
              <TableCard title="Geçmiş">
                <DataTable<ChequeView["events"][number]>
                  label="Geçmiş"
                  rows={events}
                  getRowKey={(row) => row.id}
                  columns={closedColumns("log", [
                    {
                      key: "date",
                      label: "Tarih",
                      isAlwaysVisible: true,
                      render: (row) => formatDate(row.date),
                    },
                    {
                      key: "status",
                      label: "Adım",
                      isAlwaysVisible: true,
                      render: (row) =>
                        row.isReversal
                          ? "Geri alındı"
                          : `${chequeState(row.status).label}${row.isTakenBack ? " (geri alındı)" : ""}`,
                    },
                    {
                      key: "where",
                      label: "Kim ya da nerede",
                      render: (row) => row.place ?? row.party ?? "–",
                    },
                    {
                      key: "note",
                      label: "Not",
                      isWrapped: true,
                      render: (row) =>
                        [
                          row.bankNote,
                          row.bankLiability === null
                            ? null
                            : `Bankanın sorumluluğu ${moneyText(row.bankLiability, currency)}`,
                          row.note,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "–",
                    },
                    {
                      key: "bordro",
                      srLabel: "Bordro",
                      align: "end",
                      isAlwaysVisible: true,
                      render: ({ bordro }) =>
                        bordro === null ? null : (
                          <WriteButton
                            isWrite={false}
                            type="button"
                            variant={UIVariant.GHOST}
                            size={UISize.SMALL}
                            onClick={() =>
                              print({
                                output: OUTPUT.bordro,
                                record: bordro,
                              })
                            }
                          >
                            Bordro yazdır
                          </WriteButton>
                        ),
                    },
                  ])}
                />
              </TableCard>
            ),
          },
          ...(files === null || !has("attachments")
            ? []
            : [
                {
                  id: "pictures",
                  label: "Evrak görseli",
                  content: (
                    <AttachmentPanel
                      api={files}
                      entity={{ type: CHEQUE_TARGET, id }}
                      categories={PICTURES}
                      title="Evrak görseli"
                      hasOpenButton
                      isAddPrimary={false}
                      canAddWithoutFile={false}
                    />
                  ),
                },
              ]),
        ]}
      />
      {moving === null ? null : (
        <ChequeMoveDialog
          key={`${moving}-${last?.id ?? ""}`}
          cheques={[
            {
              id,
              amount,
              currency,
              direction,
              kind,
              status,
              number: cheque.serialNo,
            },
          ]}
          to={moving}
          onClose={() => setMoving(null)}
          onSaved={reload}
        />
      )}
      {isTakingBack ? (
        <TakeBackChequeDialog
          view={view}
          onClose={() => setTakingBack(false)}
          onDone={(isLeft) => {
            setTakingBack(false);
            if (isLeft) reload();
            else land({ view: "cheques" }, "replace");
          }}
        />
      ) : null}
    </>
  );
};

export { ChequePage };
