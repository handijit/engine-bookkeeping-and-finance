import {
  useLoad,
  useProgramRecordCells,
} from "@handijitcom/app-kit/program-react";
import {
  DebtorsTable,
  ListPage,
  RulesPanel,
  useLanding,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import {
  DataTable,
  formatDate,
  formatPhone,
  RecordLink,
  StatusBadge,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import { useState } from "react";
import type { FC, ReactElement, ReactNode } from "react";

import {
  balanceText,
  countText,
  moneyText,
  MoreRows,
  useBooks,
  useList,
  useRevision,
  useSettled,
} from "../kit";
import type { Page } from "../kit";
import { filledColumns } from "../parts/cells";
import type { AccountRow } from "../parts/AccountField";
import { NewAccountDialog } from "../parts/AccountDialog";
import { FilterDialog, isFiltering } from "../parts/FilterDialog";
import type { Filters } from "../parts/FilterDialog";
import { AccountGroupList } from "../parts/lists";
import { MovementDialog } from "../parts/MovementDialog";
import { useAgingRule, usePaymentRule } from "../parts/rules";
import type { AccountsTab, Route } from "../routes";

type Debtor = {
  readonly accountId: string;
  readonly name: string;
  readonly currency: string;
  readonly balance: number;
  readonly oldestOpenDate: string | null;
  readonly dueDate: string | null;
  readonly overdueDays: number;
  readonly overdueAmount: number;
};

const TABS: readonly {
  readonly id: AccountsTab;
  readonly label: string;
  /** The kinds the tab lists; none: every one. */
  readonly kinds: readonly string[];
  /** What "Yeni" writes from this tab. */
  readonly kind: string;
}[] = [
  {
    id: "customers",
    label: "Müşteriler",
    kinds: ["customer", "both"],
    kind: "customer",
  },
  {
    id: "suppliers",
    label: "Tedarikçiler",
    kinds: ["supplier", "both"],
    kind: "supplier",
  },
  {
    id: "employees",
    label: "Personel",
    kinds: ["employee"],
    kind: "employee",
  },
  { id: "debtors", label: "Borçlular", kinds: [], kind: "customer" },
  {
    id: "creditors",
    label: "Borçlu olduklarımız",
    kinds: [],
    kind: "supplier",
  },
  { id: "all", label: "Tümü", kinds: [], kind: "customer" },
];

/** The tabs of a program that keeps customers alone. */
const CUSTOMER_TABS = TABS.filter(
  ({ id }) => id === "customers" || id === "debtors"
);

/** The small lists of the page and its rules, after the states (TASARIM section 2). */
const PANELS: readonly {
  readonly id: AccountsTab;
  readonly label: string;
  readonly content: ReactNode;
}[] = [
  { id: "groups", label: "Gruplar", content: <AccountGroupList /> },
  { id: "rules", label: "Kurallar", content: <AccountRules /> },
];

/** The lists of balances, each its own operation. */
const OWING: Readonly<Partial<Record<AccountsTab, string>>> = {
  debtors: "party.account.debtors",
  creditors: "party.account.creditors",
};

const FILTERS = [
  "group",
  "tag",
  "currency",
  "status",
  "overdue",
  "over-limit",
] as const;

type Sort = { readonly field: string; readonly direction: "asc" | "desc" };
const BY_NAME: Sort = { field: "name", direction: "asc" };

/** Cariler > Kurallar: how late debts are split, what an early or a late payment changes. */
function AccountRules(): ReactElement {
  const { has, say } = useBooks();
  const aging = useAgingRule();
  const payment = usePaymentRule();
  return (
    <RulesPanel
      sections={[
        {
          id: "aging",
          label: "Yaşlandırma",
          description:
            "Geciken borçlar raporlarda bu gün sayılarına göre sütunlara ayrılır.",
          ...aging,
        },
        ...(has("schedules")
          ? [
              {
                id: "payment",
                label: "Erken ve geç ödeme",
                description: say(
                  "İskonto tahsilat yazarken, faiz carinin sayfasında önerilir; siz onaylamadan hiçbiri uygulanmaz. Yeni faiz oranı yarından başlar."
                ),
                ...payment,
              },
            ]
          : []),
      ]}
    />
  );
}

/** Cariler (ListPage): by what they are, who owes, each row opening its card. */
const AccountsPage: FC<{ readonly tab?: AccountsTab }> = ({
  tab = "customers",
}) => {
  const { call, lower, profile, recordOf, say, term } = useBooks();
  const tabs = profile.accounts === "customers" ? CUSTOMER_TABS : TABS;
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const [search, setSearch] = useTabState("search", "");
  const settled = useSettled(search);
  const [filters, setFilters] = useTabState<Filters>("filters", {});
  const [sort, setSort] = useState<Sort>(BY_NAME);
  const [dialog, setDialog] = useState<"new" | "movement" | "filter" | null>(
    null
  );
  const [revision, reload] = useRevision();
  const current = tabs.find(({ id }) => id === tab) ?? tabs[0];
  const { kind, kinds } = current as (typeof TABS)[number];
  const isDebtors = tab === "debtors";
  const panel = PANELS.find(({ id }) => id === tab);
  /** The tabs of who owes and whom we owe: no filter of the card narrows them. */
  const owing = OWING[tab];
  const isListed = owing === undefined && panel === undefined;

  const counts = useLoad(async () => {
    const totals = await Promise.all(
      tabs.map(({ id, kinds: of }) =>
        OWING[id] !== undefined
          ? call<Page<unknown>>(OWING[id], { limit: 1 })
          : call<Page<unknown>>("party.account:list", {
              ...(of.length === 0 ? {} : { filters: { kind: of } }),
              limit: 1,
            })
      )
    );
    return Object.fromEntries(
      tabs.map(({ id }, index) => [id, totals[index]?.total ?? 0])
    ) as Record<AccountsTab, number>;
  }, [revision]);
  const text = settled.trim() === "" ? {} : { search: settled.trim() };
  const accounts = useList<AccountRow>(
    isListed ? "party.account:list" : isDebtors ? null : (owing ?? null),
    isListed
      ? {
          ...text,
          filters: {
            ...filters,
            ...(kinds.length === 0 ? {} : { kind: kinds }),
          },
          sort,
        }
      : text,
    revision
  );
  const debtors = useList<Debtor>(
    isDebtors ? "party.account.debtors" : null,
    text,
    revision
  );
  const list = isDebtors ? debtors : accounts;
  const shown = list.data?.rows.length ?? 0;
  const isFiltered =
    settled.trim() !== "" || (isListed && isFiltering(filters));
  const many = lower("account");

  const sorted = (field: string) =>
    // The largest debt first: that list is not sorted by hand.
    isListed
      ? {
          isSortable: true,
          ...(sort.field === field
            ? {
                ariaSort:
                  sort.direction === "asc"
                    ? ("ascending" as const)
                    : ("descending" as const),
              }
            : {}),
        }
      : {};
  const cells = useProgramRecordCells<AccountRow>("account", {
    onChanged: reload,
  });
  const columns: DataTableColumn<AccountRow>[] = [
    {
      key: "name",
      label: term("account"),
      isAlwaysVisible: true,
      ...sorted("name"),
      readOnly: "page",
      render: (row) => (
        <RecordLink onOpen={() => open(row.id)}>{row.name}</RecordLink>
      ),
    },
    {
      key: "last_work",
      label: "Son işlem",
      readOnly: "computed",
      render: (row) => row.last_work,
    },
    {
      key: "balance",
      label: "Güncel borç",
      isNumeric: true,
      isAlwaysVisible: true,
      ...sorted("balance"),
      readOnly: "computed",
      render: (row) => balanceText(row.balance, row.currency),
    },
    {
      key: "overdue",
      label: "Vadesi geçen",
      isMoney: true,
      ...sorted("overdue"),
      readOnly: "computed",
      render: (row) =>
        row.overdue > 0 ? (
          <StatusBadge tone="danger">
            {moneyText(row.overdue, row.currency)}
          </StatusBadge>
        ) : (
          ""
        ),
    },
    {
      key: "credit_limit",
      label: "Risk limiti",
      isMoney: true,
      ...cells("credit_limit"),
      render: (row) => moneyText(row.credit_limit, row.currency),
    },
    {
      key: "last_movement",
      label: "Son hareket",
      ...sorted("last_movement"),
      readOnly: "computed",
      render: (row) =>
        row.last_movement === null ? "" : formatDate(row.last_movement),
    },
    {
      key: "phone",
      label: "Telefon",
      ...cells("phone"),
      render: (row) => (row.phone === null ? "" : formatPhone(row.phone)),
    },
    {
      key: "group_name",
      label: "Grup",
      readOnly: "page",
      render: (row) => row.group_name ?? "",
    },
  ];
  const open = (id: string, at?: string): void =>
    navigation.navigate({
      view: "account",
      id,
      ...(at === undefined ? {} : { tab: at }),
    });
  const definition = recordOf("account");
  return (
    <>
      <ListPage
        title={term("account.plural")}
        {...(panel === undefined
          ? {
              primaryAction: {
                label: `Yeni ${many}`,
                onClick: () => setDialog("new"),
              },
            }
          : {})}
        moreActions={[
          {
            id: "movement",
            label: "Hızlı hareket",
            onSelect: () => setDialog("movement"),
          },
          {
            id: "import",
            label: "Excel'den aktar",
            onSelect: () => navigation.navigate({ view: "import" }),
          },
        ]}
        tabs={{
          items: [
            ...tabs.map(({ id, label }) => ({
              id,
              label,
              count: counts.data?.[id] ?? 0,
            })),
            ...PANELS.map(({ id, label }) => ({ id, label })),
          ],
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            navigation.replace({ view: "accounts", tab: id as AccountsTab });
          },
        }}
        {...(panel === undefined ? {} : { panel: panel.content })}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ad, telefon ya da vergi no",
        }}
        {...(isListed ? { onOpenFilter: () => setDialog("filter") } : {})}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={shown === 0}
        isFiltered={isFiltered}
        onClearFilter={() => {
          setSearch("");
          setFilters({});
        }}
        empty={
          isDebtors
            ? {
                title: `Borçlu ${many} yok.`,
                description:
                  "Vadesi gelen ve geciken borçlar burada en eskisinden başlayarak listelenir.",
              }
            : tab === "creditors"
              ? {
                  title: "Kimseye borcunuz yok.",
                  description:
                    "Sizden alacağı olanlar burada en yüksek tutardan başlayarak listelenir.",
                }
              : {
                  title: `Burada henüz ${many} yok.`,
                  description: say(
                    "İlk cariyi ekleyin ya da Excel dosyanızdan alın."
                  ),
                  action: {
                    label: `Yeni ${many}`,
                    onClick: () => setDialog("new"),
                  },
                }
        }
        footer={{
          count: countText(list.data, many),
          hint: <MoreRows list={list} />,
        }}
        testId="accounts"
      >
        {isDebtors ? (
          <DebtorsTable
            rows={(debtors.data?.rows ?? []).map(({ accountId, ...row }) => ({
              ...row,
              account: accountId,
            }))}
            onOpen={(id) => open(id, "statement")}
          />
        ) : (
          <DataTable<AccountRow>
            label={term("account.plural")}
            rows={accounts.data?.rows ?? []}
            getRowKey={(row) => row.id}
            onRowActivate={(row) => open(row.id)}
            onSort={(field, direction) =>
              setSort({
                field,
                direction: direction === "ascending" ? "asc" : "desc",
              })
            }
            columns={filledColumns(
              accounts.data?.rows ?? [],
              ["last_work", "last_movement", "group_name"],
              columns
            )}
          />
        )}
      </ListPage>
      {dialog === "new" ? (
        <NewAccountDialog
          kind={kind}
          name={/\p{L}/u.test(settled) ? settled.trim() : ""}
          onClose={() => setDialog(null)}
          onSaved={(id) => {
            setDialog(null);
            land({ view: "account", id });
          }}
        />
      ) : null}
      {dialog === "movement" ? (
        <MovementDialog onClose={() => setDialog(null)} onSaved={reload} />
      ) : null}
      {dialog === "filter" && definition !== undefined ? (
        <FilterDialog
          definition={definition}
          only={FILTERS}
          values={filters}
          onClose={() => setDialog(null)}
          onApply={(next) => {
            setFilters(next);
            setDialog(null);
          }}
        />
      ) : null}
    </>
  );
};

export { AccountsPage };
