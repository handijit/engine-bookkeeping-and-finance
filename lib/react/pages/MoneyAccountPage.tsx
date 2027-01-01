import {
  ProgramRecordDialog,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  TableCard,
  useNavigation,
} from "@handijitcom/app-kit/react";
import { formatPct } from "@handijitcom/app-kit";
import type { MovementListRow } from "@handijitcom/domain-treasury";
import {
  MONEY_KINDS,
  MONEY_TEXTS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { currencyLabelOf } from "@handijitcom/tr-codes";
import {
  ConfirmDialog,
  DataTable,
  EmptyState,
  formatDate,
  FormGrid,
  FormGridItem,
  ReadOnlyValue,
} from "@handijitcom/ui";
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
} from "../kit";
import { EntryDialog, MoveDialog } from "../parts/MoneyDialogs";
import { StatementMatching } from "../parts/StatementMatching";
import type { MoneyAccount } from "../parts/MoneyDialogs";
import type { Route } from "../routes";
import { kindOf, owes } from "./TreasuryPage";
import { closedColumns, filledColumns } from "../parts/cells";

type Account = MoneyAccount & {
  readonly bank_name: string | null;
  readonly branch: string | null;
  readonly iban: string | null;
  readonly account_no: string | null;
  readonly interest_rate: number | null;
  readonly renewal_on: string | null;
  readonly note: string | null;
};
type Line = Pick<
  MovementListRow,
  | "id"
  | "date"
  | "kind"
  | "amount"
  | "currency"
  | "partyName"
  | "description"
  | "documentRef"
> & { readonly balance: number };

/** What a card's dialog edits, by what it is (at most seven fields). */
const FIELDS: Readonly<Record<string, readonly string[]>> = {
  cash: ["name", "note"],
  bank: [
    "name",
    "bank_name",
    "branch",
    "iban",
    "account_no",
    "credit_limit",
    "allow_negative",
  ],
  pos: [
    "name",
    "bank_name",
    "commission_ppm",
    "settlement_days",
    "settlement_account_id",
    "note",
  ],
};
const CREDIT_FIELDS = [
  "name",
  "bank_name",
  "account_no",
  "credit_limit",
  "interest_rate",
  "renewal_on",
  "note",
] as const;

type MoneyAccountPageProps = { readonly id: string; readonly tab?: string };

/** A till, a bank, a card or a loan (RecordPage): its lines with the balance after each. */
const MoneyAccountPage: FC<MoneyAccountPageProps> = ({
  id,
  tab = "movements",
}) => {
  const { call, has, term } = useBooks();
  const act = useAct();
  const navigation = useNavigation<Route>();
  const [revision, reload] = useRevision();
  const [dialog, setDialog] = useState<
    "edit" | "expense" | "income" | "transfer" | "retire" | null
  >(null);
  const load = useLoad(
    () => call<Account>("treasury.account:get", id),
    [id, revision]
  );
  const lines = useList<Line>(
    "treasury.account.statement",
    { account: id },
    revision
  );
  const account = load.data;
  const back = {
    label: term("moneyAccount.plural"),
    onClick: () => navigation.navigate({ view: "treasury" }),
  };
  if (account === null)
    return (
      <RecordPage
        title={term("moneyAccount")}
        back={back}
        tabs={[]}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
      />
    );
  const { currency, kind, name } = account;
  const isCredit = !MONEY_KINDS.includes(kind);
  const close = (): void => setDialog(null);
  const saved = (): void => {
    close();
    reload();
  };
  const facts = [
    ["Tür", kindOf(kind)],
    ["Para birimi", currencyLabelOf(currency)],
    ...(kind === "cash"
      ? []
      : [
          ["Banka", account.bank_name],
          ["Şube", account.branch],
          ["IBAN", account.iban],
          [
            isCredit ? "Kart ya da sözleşme no" : "Hesap numarası",
            account.account_no,
          ],
        ]),
    ...(isCredit || account.credit_limit !== null
      ? [
          ["Limit", moneyText(account.credit_limit, currency)],
          ["Kullanılabilir", moneyText(account.available, currency)],
        ]
      : []),
    ...(isCredit
      ? [
          [
            "Faiz oranı",
            account.interest_rate === null
              ? null
              : formatPct(account.interest_rate as never),
          ],
          [
            "Yenileme günü",
            account.renewal_on === null ? null : formatDate(account.renewal_on),
          ],
        ]
      : []),
    ["Not", account.note],
  ] as const;
  const rows = lines.data?.rows ?? [];
  return (
    <>
      <RecordPage
        title={name}
        status={{
          label: owes(account)
            ? `${moneyText(-account.balance, account.currency)} borçlu`
            : moneyText(account.balance, account.currency),
          tone: account.balance < 0 ? "warning" : "success",
        }}
        meta={[
          kindOf(kind),
          account.bank_name,
          account.is_active ? null : "Kullanımda değil",
        ]
          .filter(Boolean)
          .join(" · ")}
        back={back}
        {...(account.is_active
          ? {
              nextStep: {
                label: "Gider yaz",
                onClick: () => setDialog("expense"),
                isWrite: true,
                isNew: true,
              },
              secondaryActions: [
                kind === "cash"
                  ? {
                      id: "day-end",
                      label: "Gün sonu",
                      onSelect: () => navigation.navigate({ view: "day-end" }),
                    }
                  : {
                      id: "transfer",
                      label: "Virman",
                      onSelect: () => setDialog("transfer"),
                      isWrite: true,
                    },
              ],
            }
          : {})}
        actions={[
          ...(account.is_active
            ? [
                {
                  id: "income",
                  label: "Gelir yaz",
                  onSelect: () => setDialog("income"),
                  isWrite: true,
                },
                ...(kind === "cash"
                  ? [
                      {
                        id: "transfer",
                        label: "Virman",
                        onSelect: () => setDialog("transfer"),
                        isWrite: true,
                      },
                    ]
                  : []),
              ]
            : []),
          {
            id: "edit",
            label: "Bilgileri düzenle",
            onSelect: () => setDialog("edit"),
            isWrite: true,
          },
          account.is_active
            ? {
                id: "retire",
                label: "Kullanımdan kaldır",
                onSelect: () => setDialog("retire"),
                isWrite: true,
              }
            : {
                id: "use",
                label: "Yeniden kullan",
                onSelect: () =>
                  act(
                    "treasury.account:save",
                    { id, version: account.version, is_active: true },
                    `${name} yeniden kullanımda.`
                  ).then(reload),
                isWrite: true,
              },
        ]}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "money-account", id, tab: next })
        }
        error={load.error}
        onRetry={load.reload}
        testId="money-account"
        tabs={[
          {
            id: "movements",
            label: "Hareketler",
            frame: "cards",
            content: (
              <TableCard
                title="Hareketler"
                footer={
                  <>
                    {countText(lines.data, "hareket")}
                    <MoreRows list={lines} />
                  </>
                }
              >
                {rows.length === 0 && !lines.isLoading ? (
                  <EmptyState
                    title="Henüz hareket yok."
                    description="Buradan ödenen giderler, yatan paralar ve virmanlar burada görünür."
                  />
                ) : (
                  <DataTable<Line>
                    label="Hareketler"
                    rows={rows}
                    isLoading={lines.isLoading && lines.data === null}
                    error={lines.error}
                    getRowKey={(row) => row.id}
                    onRowActivate={(row) =>
                      navigation.navigate({ view: "cash-movement", id: row.id })
                    }
                    columns={closedColumns(
                      "log",
                      filledColumns(
                        rows,
                        ["partyName", "description", "documentRef"],
                        [
                          {
                            key: "date",
                            label: "Tarih",
                            render: (row) => formatDate(row.date),
                          },
                          {
                            // A long text takes a second line: the amounts after it stay in sight at 1280 pixels.
                            key: "kind",
                            isWrapped: true,
                            className: "hd-bookkeeping-narrow",
                            label: "Hareket",
                            isAlwaysVisible: true,
                            render: (row) =>
                              MONEY_TEXTS.movementKinds[row.kind] ?? row.kind,
                          },
                          {
                            key: "partyName",
                            isWrapped: true,
                            className: "hd-bookkeeping-narrow",
                            label: "Kime ya da kimden",
                            render: (row) => row.partyName ?? "",
                          },
                          {
                            key: "description",
                            label: "Açıklama",
                            isWrapped: true,
                            className: "hd-bookkeeping-narrow",
                            render: (row) => row.description ?? "",
                          },
                          {
                            key: "documentRef",
                            isWrapped: true,
                            className: "hd-bookkeeping-narrow",
                            label: "Belge no",
                            render: (row) => row.documentRef ?? "",
                          },
                          {
                            key: "in",
                            label: "Giren",
                            isMoney: true,
                            render: (row) =>
                              row.amount > 0
                                ? moneyText(row.amount, row.currency)
                                : "",
                          },
                          {
                            key: "out",
                            label: "Çıkan",
                            isMoney: true,
                            render: (row) =>
                              row.amount < 0
                                ? moneyText(-row.amount, row.currency)
                                : "",
                          },
                          {
                            key: "balance",
                            label: isCredit ? "Kalan borç" : "Kalan",
                            isMoney: true,
                            isAlwaysVisible: true,
                            render: (row) =>
                              moneyText(
                                isCredit ? -row.balance : row.balance,
                                currency
                              ),
                          },
                        ]
                      )
                    )}
                  />
                )}
              </TableCard>
            ),
          },
          ...(kind !== "cash" && has("reconciliation")
            ? [
                {
                  id: "matching",
                  label: "Ekstre eşleştirme",
                  frame: "cards" as const,
                  content: (
                    <StatementMatching account={account} onChanged={reload} />
                  ),
                },
              ]
            : []),
          {
            id: "details",
            label: "Bilgiler",
            frame: "cards",
            content: (
              <ContentCard title="Bilgiler">
                <FormGrid>
                  {facts.map(([label, value]) => (
                    <FormGridItem key={label} span={4}>
                      <ReadOnlyValue label={label ?? ""} value={value ?? "–"} />
                    </FormGridItem>
                  ))}
                </FormGrid>
              </ContentCard>
            ),
          },
        ]}
      />
      {dialog === "edit" ? (
        <ProgramRecordDialog
          record="money_account"
          title="Bilgileri düzenle"
          row={account}
          fields={FIELDS[kind] ?? CREDIT_FIELDS}
          onClose={close}
          onSaved={saved}
        />
      ) : null}
      {dialog === "expense" || dialog === "income" ? (
        <EntryDialog
          kind={dialog}
          account={id}
          onClose={close}
          onSaved={reload}
        />
      ) : null}
      {dialog === "transfer" ? (
        <MoveDialog from={id} onClose={close} onSaved={reload} />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "retire"}
        onClose={close}
        kind="warning"
        title={`${name} kullanımdan kaldırılsın mı?`}
        description="Yeni hareketlerde seçilmez; geçmiş hareketleri ve raporları kalır. İçindeki para ya da borç sıfır olmalıdır."
        confirmLabel="Kullanımdan kaldır"
        onConfirm={async () => {
          close();
          if (
            await act(
              "treasury.account:remove",
              { id, version: account.version },
              `${name} kullanımdan kaldırıldı.`
            )
          )
            reload();
        }}
      />
    </>
  );
};

export { MoneyAccountPage };
