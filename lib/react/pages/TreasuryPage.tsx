import {
  ProgramRecordDialog,
  useLoad,
  useProgramRecordCells,
} from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  useLanding,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import type { RecordCell } from "@handijitcom/app-kit/records";
import {
  MONEY_ACCOUNT_KINDS,
  MONEY_KINDS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import {
  DataTable,
  formatDate,
  RecordLink,
  StatusBadge,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import { useState } from "react";
import type { FC, ReactNode } from "react";

import {
  countText,
  MoreRows,
  moneyText,
  useBooks,
  useList,
  useRevision,
  useSettled,
} from "../kit";
import type { Page } from "../kit";
import { FilterDialog, isFiltering } from "../parts/FilterDialog";
import type { Filters } from "../parts/FilterDialog";
import { CashCategoryList, MatchRuleList, QuickTextList } from "../parts/lists";
import { EntryDialog, MoveDialog } from "../parts/MoneyDialogs";
import type { MoneyAccount } from "../parts/MoneyDialogs";
import type { Route, TreasuryTab } from "../routes";
import { closedColumns, filledColumns } from "../parts/cells";

type MovementRow = {
  readonly id: string;
  readonly date: string;
  readonly category_name: string | null;
  readonly kind_name: string;
  readonly account_name: string;
  readonly description: string | null;
  readonly party_name: string | null;
  readonly document_ref: string | null;
  readonly currency: string;
  readonly money_in: number | null;
  readonly money_out: number | null;
};

const NEW_ACCOUNT = [
  "name",
  "kind",
  "currency",
  "opening_balance",
  "opening_rate",
  "bank_name",
  "iban",
] as const;
const ACCOUNT_FILTERS = ["kind", "active"] as const;
const MOVEMENT_FILTERS = ["account", "category", "date"] as const;

const kindOf = (kind: string): string =>
  MONEY_ACCOUNT_KINDS.find(({ value }) => value === kind)?.label ?? "";

/** A card, a loan or a lease owes; a till or a bank holds, however low it falls. */
const owes = ({
  balance,
  kind,
}: Pick<MoneyAccount, "balance" | "kind">): boolean =>
  !MONEY_KINDS.includes(kind) && balance < 0;

const accountColumns = (
  cells: (key: string) => RecordCell<MoneyAccount>,
  open: (row: MoneyAccount) => void
): DataTableColumn<MoneyAccount>[] => [
  {
    key: "name",
    label: "Ad",
    isAlwaysVisible: true,
    readOnly: "page",
    render: (row) => (
      <RecordLink onOpen={() => open(row)}>{row.name}</RecordLink>
    ),
  },
  {
    key: "kind",
    label: "Tür",
    readOnly: "page",
    render: (row) =>
      row.is_active ? (
        kindOf(row.kind)
      ) : (
        <StatusBadge tone="neutral">Kullanımda değil</StatusBadge>
      ),
  },
  {
    key: "balance",
    label: "Bakiye",
    isMoney: true,
    readOnly: "computed",
    isAlwaysVisible: true,
    render: (row) => moneyText(owes(row) ? null : row.balance, row.currency),
  },
  {
    key: "debt",
    label: "Borç",
    isMoney: true,
    readOnly: "computed",
    render: (row) => moneyText(owes(row) ? -row.balance : null, row.currency),
  },
  {
    key: "credit_limit",
    label: "Limit",
    isMoney: true,
    ...cells("credit_limit"),
    render: (row) => moneyText(row.credit_limit, row.currency),
  },
  {
    key: "available",
    label: "Kullanılabilir",
    isMoney: true,
    readOnly: "computed",
    render: (row) => moneyText(row.available, row.currency),
  },
  {
    key: "bank_name",
    label: "Banka",
    ...cells("bank_name"),
    render: (row) => row.bank_name ?? "",
  },
  {
    key: "iban",
    label: "IBAN",
    ...cells("iban"),
    render: (row) => row.iban ?? "",
  },
];

const MOVEMENT_COLUMNS = closedColumns<MovementRow>("log", [
  { key: "date", label: "Tarih", render: (row) => formatDate(row.date) },
  {
    // A long text takes a second line: the amounts after it stay in sight at 1280 pixels.
    key: "category",
    isWrapped: true,
    className: "hd-bookkeeping-narrow",
    label: "Tür",
    isAlwaysVisible: true,
    render: (row) => row.category_name ?? row.kind_name,
  },
  {
    key: "party_name",
    isWrapped: true,
    className: "hd-bookkeeping-narrow",
    label: "Kime ya da kimden",
    render: (row) => row.party_name ?? "",
  },
  {
    key: "description",
    label: "Açıklama",
    isWrapped: true,
    className: "hd-bookkeeping-narrow",
    render: (row) => row.description ?? "",
  },
  {
    key: "document_ref",
    isWrapped: true,
    className: "hd-bookkeeping-narrow",
    label: "Belge no",
    render: (row) => row.document_ref ?? "",
  },
  {
    key: "account",
    isWrapped: true,
    className: "hd-bookkeeping-narrow",
    label: "Kasa ya da banka",
    render: (row) => row.account_name,
  },
  {
    key: "in",
    label: "Gelir",
    isMoney: true,
    render: (row) => moneyText(row.money_in, row.currency),
  },
  {
    key: "out",
    label: "Gider",
    isMoney: true,
    isAlwaysVisible: true,
    render: (row) => moneyText(row.money_out, row.currency),
  },
]);

/** The small lists of the page, after its records (TASARIM section 2). */
const PANELS: readonly {
  readonly id: TreasuryTab;
  readonly label: string;
  readonly content: ReactNode;
  /** The module it is part of, when the page's own is not enough. */
  readonly module?: "reconciliation";
}[] = [
  {
    id: "categories",
    label: "Gelir ve gider türleri",
    content: <CashCategoryList />,
  },
  { id: "quick-texts", label: "Hazır açıklamalar", content: <QuickTextList /> },
  {
    id: "match-rules",
    label: "Eşleştirme kuralları",
    content: <MatchRuleList />,
    module: "reconciliation",
  },
];

type Dialog = "account" | "expense" | "income" | "transfer" | "filter";

/** Kasa ve banka (ListPage): what stands where, and what came in and went out for what. */
const TreasuryPage: FC<{
  readonly tab?: TreasuryTab;
  /** The one kind of account the bottom bar opened the list for. */
  readonly kind?: "cash" | "bank";
}> = ({ tab = "accounts", kind }) => {
  const { call, has, recordOf, term } = useBooks();
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const [search, setSearch] = useTabState("search", "");
  const settled = useSettled(search).trim();
  const [filters, setFilters] = useTabState<Filters>(
    "filters",
    kind === undefined ? {} : { kind: [kind] }
  );
  /** What the route opened the list on holds until another filter is chosen: asked again, it opens on it. */
  const narrow = (next: Filters): void => {
    setFilters(next);
    navigation.replace({ view: "treasury", tab });
  };
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [revision, reload] = useRevision();
  const panel = PANELS.find(({ id }) => id === tab);
  const isAccounts = tab === "accounts";
  const counts = useLoad(async () => {
    const [accounts, movements] = await Promise.all([
      call<Page<unknown>>("treasury.account:list", {
        filters: { active: true },
        limit: 1,
      }),
      call<Page<unknown>>("treasury.movement:list", { limit: 1 }),
    ]);
    return { accounts: accounts.total, movements: movements.total };
  }, [revision]);
  const text = settled === "" ? {} : { search: settled };
  const accounts = useList<MoneyAccount>(
    isAccounts ? "treasury.account:list" : null,
    { ...text, filters: { active: true, ...filters } },
    revision
  );
  const movements = useList<MovementRow>(
    tab === "movements" ? "treasury.movement:list" : null,
    { ...text, filters },
    revision
  );
  const list = isAccounts ? accounts : movements;
  const shown = list.data?.rows.length ?? 0;
  const definition = recordOf(isAccounts ? "money_account" : "cash_movement");
  const cells = useProgramRecordCells<MoneyAccount>("money_account", {
    onChanged: reload,
  });
  const openAccount = ({ id }: MoneyAccount): void =>
    navigation.navigate({ view: "money-account", id });
  const close = (): void => setDialog(null);
  const newAccount = {
    label: "Yeni kasa ya da banka",
    onClick: () => setDialog("account"),
  };
  const spend = { label: "Gider yaz", onClick: () => setDialog("expense") };
  return (
    <>
      <ListPage
        title={term("moneyAccount.plural")}
        {...(panel === undefined
          ? { primaryAction: { ...spend, isNew: true } }
          : {})}
        moreActions={[
          {
            id: "day-end",
            label: "Gün sonu",
            onSelect: () => navigation.navigate({ view: "day-end" }),
          },
          {
            id: "income",
            label: "Gelir yaz",
            onSelect: () => setDialog("income"),
            isWrite: true,
          },
          {
            id: "transfer",
            label: "Virman",
            onSelect: () => setDialog("transfer"),
            isWrite: true,
          },
          {
            id: "account",
            label: newAccount.label,
            onSelect: newAccount.onClick,
            isWrite: true,
          },
          {
            id: "day-ends",
            label: "Geçmiş gün sonları",
            onSelect: () => navigation.navigate({ view: "day-ends" }),
          },
          {
            id: "import",
            label: "Excel'den aktar",
            onSelect: () => navigation.navigate({ view: "import" }),
          },
        ]}
        tabs={{
          items: [
            {
              id: "accounts",
              label: "Kasa ve bankalar",
              count: counts.data?.accounts ?? 0,
            },
            {
              id: "movements",
              label: "Gelir ve gider",
              count: counts.data?.movements ?? 0,
            },
            ...PANELS.filter(
              ({ module }) => module === undefined || has(module)
            ).map(({ id, label }) => ({ id, label })),
          ],
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            setFilters({});
            navigation.replace({ view: "treasury", tab: id as TreasuryTab });
          },
        }}
        {...(panel === undefined ? {} : { panel: panel.content })}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: isAccounts
            ? "Ad, banka ya da IBAN"
            : "Açıklama ya da belge no",
        }}
        onOpenFilter={() => setDialog("filter")}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={shown === 0}
        isFiltered={settled !== "" || isFiltering(filters)}
        onClearFilter={() => {
          setSearch("");
          narrow({});
        }}
        empty={
          isAccounts
            ? {
                title: "Henüz kasa ya da banka yok.",
                description:
                  "Kasanızı, bankalarınızı ve kartlarınızı bugünkü bakiyeleriyle ekleyin.",
                action: newAccount,
              }
            : {
                title: "Henüz gelir ya da gider yok.",
                description:
                  "Kira, elektrik, yakıt gibi giderlerinizi yazın; raporlarda türüne göre toplanır.",
                action: spend,
              }
        }
        footer={{
          count: countText(list.data, isAccounts ? "kayıt" : "hareket"),
          hint: <MoreRows list={list} />,
        }}
        testId="treasury"
      >
        {isAccounts ? (
          <DataTable<MoneyAccount>
            label="Kasa ve bankalar"
            rows={accounts.data?.rows ?? []}
            getRowKey={(row) => row.id}
            onRowActivate={openAccount}
            columns={filledColumns(
              accounts.data?.rows ?? [],
              ["credit_limit", "available", "bank_name", "iban"],
              accountColumns(cells, openAccount)
            )}
          />
        ) : (
          <DataTable<MovementRow>
            label="Gelir ve gider"
            rows={movements.data?.rows ?? []}
            getRowKey={(row) => row.id}
            onRowActivate={({ id }) =>
              navigation.navigate({ view: "cash-movement", id })
            }
            columns={filledColumns(
              movements.data?.rows ?? [],
              ["party_name", "description", "document_ref"],
              MOVEMENT_COLUMNS
            )}
          />
        )}
      </ListPage>
      {dialog === "account" ? (
        <ProgramRecordDialog
          record="money_account"
          title={newAccount.label}
          fields={NEW_ACCOUNT}
          onClose={close}
          onSaved={(row) => {
            close();
            land({
              view: "money-account",
              id: row.id as string,
            });
          }}
        />
      ) : null}
      {dialog === "expense" || dialog === "income" ? (
        <EntryDialog kind={dialog} onClose={close} onSaved={reload} />
      ) : null}
      {dialog === "transfer" ? (
        <MoveDialog onClose={close} onSaved={reload} />
      ) : null}
      {dialog === "filter" && definition !== undefined ? (
        <FilterDialog
          definition={definition}
          only={isAccounts ? ACCOUNT_FILTERS : MOVEMENT_FILTERS}
          values={filters}
          onClose={close}
          onApply={(next) => {
            narrow(next);
            close();
          }}
        />
      ) : null}
    </>
  );
};

export { kindOf, owes, TreasuryPage };
