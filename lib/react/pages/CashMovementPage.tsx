import { formatPct, formatRate } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  Reference,
  useNavigation,
} from "@handijitcom/app-kit/react";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import type { MovementListRow } from "@handijitcom/domain-treasury";
import type { ReversibleMovement } from "@handijitcom/domain-treasury/react";
import { OUTPUT } from "@handijitcom/engine-bookkeeping-and-finance";
import {
  formatDate,
  FormGrid,
  FormGridItem,
  ReadOnlyValue,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC, ReactNode } from "react";

import { moneyText, useAttachmentApi, useBooks, useRevision } from "../kit";
import { TakeBackDialog } from "../parts/MoneyDialogs";
import type { Route } from "../routes";

type Movement = MovementListRow & {
  readonly categoryName: string | null;
  readonly kindName: string;
  /** The cari the money came from or went to; null for an expense. */
  readonly partyAccountId: string | null;
};

const PAPER_KINDS = [
  { value: "fis", label: "Fiş" },
  { value: "fatura", label: "Fatura" },
  { value: "dekont", label: "Dekont" },
  { value: "diger", label: "Diğer" },
];

/** One line of a till or a bank: what it was for, its receipt, and taking it back. */
const CashMovementPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab = "summary",
}) => {
  const { call, has, print, term } = useBooks();
  const navigation = useNavigation<Route>();
  const files = useAttachmentApi();
  const [revision, reload] = useRevision();
  const [isTakingBack, setTakingBack] = useState(false);
  const load = useLoad(
    () => call<Movement>("treasury.movement.view", { id }),
    [id, revision]
  );
  const movement = load.data;
  const back = {
    label: term("moneyAccount.plural"),
    onClick: () => navigation.navigate({ view: "treasury", tab: "movements" }),
  };
  if (movement === null)
    return (
      <RecordPage
        title="Hareket"
        back={back}
        tabs={[]}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
      />
    );
  const { accountId, amount, currency, partyAccountId, partyName, undo } =
    movement;
  const isTakenBack =
    movement.reversedBy !== null || movement.takenBackBy !== null;
  const facts: readonly (readonly [string, ReactNode])[] = [
    ["Tarih", formatDate(movement.date)],
    [amount > 0 ? "Giren" : "Çıkan", moneyText(Math.abs(amount), currency)],
    [
      term("moneyAccount"),
      <Reference
        key="account"
        text={movement.accountName}
        onOpen={() =>
          navigation.navigate({ view: "money-account", id: accountId })
        }
      />,
    ],
    [term("cashCategory"), movement.categoryName],
    [
      "KDV",
      movement.vatRate === null
        ? null
        : `${moneyText(movement.vatAmount, currency)} (${formatPct(movement.vatRate)})`,
    ],
    [
      "Kime ya da kimden",
      partyAccountId === null || partyName === null ? (
        partyName
      ) : (
        <Reference
          key="party"
          text={partyName}
          onOpen={() =>
            navigation.navigate({ view: "account", id: partyAccountId })
          }
        />
      ),
    ],
    ["Belge no", movement.documentRef],
    ...(currency === "TRY"
      ? []
      : [["Kur", formatRate(movement.rate)] as const]),
    ["Açıklama", movement.description],
  ];
  return (
    <>
      <RecordPage
        title={movement.categoryName ?? movement.kindName}
        status={
          isTakenBack
            ? { label: "Geri alındı", tone: "neutral" }
            : {
                label: moneyText(Math.abs(amount), currency),
                tone: amount > 0 ? "success" : "info",
              }
        }
        meta={[
          movement.kindName,
          movement.accountName,
          formatDate(movement.date),
        ]
          .filter(Boolean)
          .join(" · ")}
        back={back}
        secondaryActions={[
          ...(partyAccountId === null || isTakenBack
            ? []
            : [
                {
                  id: "receipt",
                  label: "Makbuz yazdır",
                  onSelect: () =>
                    void print({ output: OUTPUT.receipt, record: id }),
                },
              ]),
          ...(undo === null
            ? []
            : [
                {
                  id: "take-back",
                  label: "Geri al",
                  onSelect: () => setTakingBack(true),
                  isWrite: true,
                },
              ]),
        ]}
        error={load.error}
        onRetry={load.reload}
        testId="cash-movement"
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "cash-movement", id, tab: next })
        }
        tabs={[
          {
            id: "summary",
            label: "Bilgiler",
            frame: "cards",
            content: (
              <ContentCard title="Hareket">
                <FormGrid>
                  {facts.map(([label, value]) => (
                    <FormGridItem key={label} span={4}>
                      <ReadOnlyValue label={label} value={value ?? "–"} />
                    </FormGridItem>
                  ))}
                </FormGrid>
              </ContentCard>
            ),
          },
          ...(files === null || !has("attachments")
            ? []
            : [
                {
                  id: "papers",
                  label: "Fiş ve belgeler",
                  content: (
                    <AttachmentPanel
                      api={files}
                      entity={{ type: "treasury.movement", id }}
                      categories={PAPER_KINDS}
                      title="Fiş ve belgeler"
                      hasOpenButton
                      isAddPrimary={false}
                      canAddWithoutFile={false}
                    />
                  ),
                },
              ]),
        ]}
      />
      {isTakingBack ? (
        <TakeBackDialog
          movement={movement as ReversibleMovement}
          onClose={() => setTakingBack(false)}
          onDone={() => {
            setTakingBack(false);
            reload();
          }}
        />
      ) : null}
    </>
  );
};

export { CashMovementPage };
