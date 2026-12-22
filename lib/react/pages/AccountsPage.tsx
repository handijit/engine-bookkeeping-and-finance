import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  DebtorsTable,
  ListPage,
  useNavigation,
} from "@handijitcom/app-kit/react";
import {
  DataTable,
  formatDate,
  formatPhone,
  StatusBadge,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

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
import type { AccountRow } from "../parts/AccountField";
import { NewAccountDialog } from "../parts/AccountDialog";
import { FilterDialog, isFiltering } from "../parts/FilterDialog";
import type { Filters } from "../parts/FilterDialog";
import { MovementDialog } from "../parts/MovementDialog";
import type { AccountsTab, Route } from "../routes";

type Debtor = {
  readonly accountId: string;
  readonly name: string;
  readonly currency: string;
  readonly balance: number;
  readonly oldestOpenDate: string | null;
  readonly dueDate: string | null;
  readonly overdueDays: number;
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
  { id: "all", label: "Tümü", kinds: [], kind: "customer" },
];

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

/** Cariler (ListPage): by what they are, who owes, each row opening its card. */
const AccountsPage: FC<{ readonly tab?: AccountsTab }> = ({
  tab = "customers",
}) => {
  const { call, lower, term, recordOf } = useBooks();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const settled = useSettled(search);
  const [filters, setFilters] = useState<Filters>({});
  const [sort, setSort] = useState<Sort>(BY_NAME);
  const [dialog, setDialog] = useState<"new" | "movement" | "filter" | null>(
    null
  );
  const [revision, reload] = useRevision();
  const current = TABS.find(({ id }) => id === tab) ?? TABS[0];
  const { kind, kinds } = current as (typeof TABS)[number];
  const isDebtors = tab === "debtors";

  const counts = useLoad(async () => {
    const totals = await Promise.all(
      TABS.map(({ id, kinds: of }) =>
        id === "debtors"
          ? call<Page<unknown>>("party.account.debtors", { limit: 1 })
          : call<Page<unknown>>("party.account:list", {
              ...(of.length === 0 ? {} : { filters: { kind: of } }),
              limit: 1,
            })
      )
    );
    return Object.fromEntries(
      TABS.map(({ id }, index) => [id, totals[index]?.total ?? 0])
    ) as Record<AccountsTab, number>;
  }, [revision]);
  const text = settled.trim() === "" ? {} : { search: settled.trim() };
  const accounts = useList<AccountRow>(
    isDebtors ? null : "party.account:list",
    {
      ...text,
      filters: { ...filters, ...(kinds.length === 0 ? {} : { kind: kinds }) },
      sort,
    },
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
    settled.trim() !== "" || (!isDebtors && isFiltering(filters));
  const many = lower("account");

  const sorted = (field: string) => ({
    isSortable: true,
    ...(sort.field === field
      ? {
          ariaSort:
            sort.direction === "asc"
              ? ("ascending" as const)
              : ("descending" as const),
        }
      : {}),
  });
  const columns: DataTableColumn<AccountRow>[] = [
    {
      key: "name",
      label: term("account"),
      isAlwaysVisible: true,
      ...sorted("name"),
      render: (row) => row.name,
    },
    {
      key: "phone",
      label: "Telefon",
      render: (row) => (row.phone === null ? "–" : formatPhone(row.phone)),
    },
    {
      key: "balance",
      label: "Güncel borç",
      isNumeric: true,
      isAlwaysVisible: true,
      ...sorted("balance"),
      render: (row) => balanceText(row.balance, row.currency),
    },
    {
      key: "overdue",
      label: "Vadesi geçen",
      isNumeric: true,
      ...sorted("overdue"),
      render: (row) =>
        row.overdue > 0 ? (
          <StatusBadge tone="danger">
            {moneyText(row.overdue, row.currency)}
          </StatusBadge>
        ) : (
          "–"
        ),
    },
    {
      key: "last_movement",
      label: "Son hareket",
      ...sorted("last_movement"),
      render: (row) =>
        row.last_movement === null ? "–" : formatDate(row.last_movement),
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
        primaryAction={{
          label: `Yeni ${many}`,
          onClick: () => setDialog("new"),
        }}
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
          items: TABS.map(({ id, label }) => ({
            id,
            label,
            count: counts.data?.[id] ?? 0,
          })),
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            navigation.replace({ view: "accounts", tab: id as AccountsTab });
          },
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ad, telefon ya da vergi no",
        }}
        {...(isDebtors ? {} : { onOpenFilter: () => setDialog("filter") })}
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
            : {
                title: `Burada henüz ${many} yok.`,
                description: "İlk cariyi ekleyin ya da Excel dosyanızdan alın.",
                action: {
                  label: `Yeni ${many}`,
                  onClick: () => setDialog("new"),
                },
              }
        }
        footer={{
          count: countText(shown, list.data?.total ?? 0, many),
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
            columns={columns}
          />
        )}
      </ListPage>
      {dialog === "new" ? (
        <NewAccountDialog
          kind={kind}
          onClose={() => setDialog(null)}
          onSaved={(id) => {
            setDialog(null);
            open(id);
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
