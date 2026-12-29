import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  useLanding,
  useNavigation,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  DISPATCH_TYPES,
  OUTPUT,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { DocumentType } from "@handijitcom/engine-bookkeeping-and-finance";
import { DataTable, TableCheckbox, toast, UIVariant } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import {
  countText,
  MoreRows,
  useBooks,
  useList,
  useRevision,
  useSettled,
} from "../kit";
import type { Page } from "../kit";
import { FilterDialog, isFiltering } from "../parts/FilterDialog";
import type { Filters } from "../parts/FilterDialog";
import {
  CUSTOMER_NEW,
  OTHER_NEW,
  TYPE_ACTIONS,
  useDocumentColumns,
} from "../parts/documents";
import type { DocumentRow } from "../parts/documents";
import type { DocumentsTab, Route } from "../routes";

const TABS: readonly {
  readonly id: DocumentsTab;
  readonly label: string;
  readonly filters: Filters;
  /** What an empty tab says. */
  readonly empty: string;
}[] = [
  {
    id: "unpaid",
    label: "Ödenmemiş",
    filters: { state: ["open", "partial", "overdue"] },
    empty: "Ödenmemiş belge yok.",
  },
  {
    id: "draft",
    label: "Taslak",
    filters: { state: ["draft"] },
    empty: "Taslak belge yok.",
  },
  {
    id: "paid",
    label: "Ödenmiş",
    filters: { state: ["paid"] },
    empty: "Ödenmiş belge yok.",
  },
  {
    id: "dispatches",
    label: "İrsaliyeler",
    filters: { type: DISPATCH_TYPES },
    empty: "İrsaliye yok.",
  },
  {
    id: "cancelled",
    label: "İptal ve iade",
    filters: { state: ["cancelled", "returned"] },
    empty: "İptal edilmiş ya da iade edilmiş belge yok.",
  },
  { id: "all", label: "Tümü", filters: {}, empty: "Henüz belge yok." },
];

const FILTERS = ["type", "account", "date", "no-e-document"] as const;

/** Faturalar (ListPage): every document by where it stands; ticked dispatches become one invoice. */
const DocumentsPage: FC<{ readonly tab?: DocumentsTab }> = ({
  tab = "unpaid",
}) => {
  const { call, lower, printMerged, profile, recordOf, say, term } = useBooks();
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const [search, setSearch] = useTabState("search", "");
  const settled = useSettled(search);
  const [filters, setFilters] = useTabState<Filters>("filters", {});
  const [isFilterOpen, setFilterOpen] = useState(false);
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const [revision] = useRevision();
  const { empty, filters: own } = TABS.find(
    ({ id }) => id === tab
  ) as (typeof TABS)[number];
  const isDispatches = tab === "dispatches";
  const counts = useLoad(async () => {
    const totals = await Promise.all(
      TABS.map(({ filters: of }) =>
        call<Page<unknown>>("billing.document:list", { filters: of, limit: 1 })
      )
    );
    return Object.fromEntries(
      TABS.map(({ id }, index) => [id, totals[index]?.total ?? 0])
    ) as Record<DocumentsTab, number>;
  }, [revision]);
  const list = useList<DocumentRow>(
    "billing.document:list",
    {
      ...(settled.trim() === "" ? {} : { search: settled.trim() }),
      filters: { ...filters, ...own },
    },
    revision
  );
  const rows = list.data?.rows ?? [];
  const columns = useDocumentColumns(term("account"), rows, list.reload);
  const many = lower("document");
  const isTicked = (id: string): boolean => ticked.includes(id);
  const toggle = (id: string): void =>
    setTicked((all) =>
      all.includes(id) ? all.filter((each) => each !== id) : [...all, id]
    );
  const write = (type: DocumentType): void =>
    navigation.navigate({ view: "document-edit", type });
  const invoiceTicked = async (): Promise<void> => {
    try {
      const { id } = await call<{ id: string }>("billing.document.convert", {
        ids: ticked,
      });
      land({ view: "document-edit", id });
      setTicked([]);
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  const tick: DataTableColumn<DocumentRow> = {
    key: "tick",
    srLabel: "Seç",
    isAlwaysVisible: true,
    render: (row) =>
      row.state === "issued" ? (
        <TableCheckbox
          label={`${row.number ?? ""} seç`}
          checked={isTicked(row.id)}
          onChange={() => toggle(row.id)}
        />
      ) : null,
  };
  const definition = recordOf("document");
  return (
    <>
      <ListPage
        title={term("document.plural")}
        primaryAction={{
          label: TYPE_ACTIONS.sales_invoice.create,
          isNew: true,
          onClick: () => write("sales_invoice"),
        }}
        {...(profile.accounts === "customers"
          ? {}
          : {
              actions: (
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  onClick={() => write("purchase_invoice")}
                >
                  {TYPE_ACTIONS.purchase_invoice.create}
                </WriteButton>
              ),
            })}
        moreActions={(profile.accounts === "customers"
          ? CUSTOMER_NEW
          : OTHER_NEW
        ).map((type) => ({
          id: type,
          label: TYPE_ACTIONS[type].create,
          onSelect: () => write(type),
          isWrite: true,
        }))}
        tabs={{
          items: TABS.map(({ id, label }) => ({
            id,
            label,
            count: counts.data?.[id] ?? 0,
          })),
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            setTicked([]);
            navigation.replace({ view: "documents", tab: id as DocumentsTab });
          },
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: say("Belge no ya da cari adı"),
        }}
        onOpenFilter={() => setFilterOpen(true)}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={rows.length === 0}
        isFiltered={settled.trim() !== "" || isFiltering(filters)}
        onClearFilter={() => {
          setSearch("");
          setFilters({});
        }}
        empty={{
          title: empty,
          description: "Kestiğiniz ve girdiğiniz belgeler burada listelenir.",
          action: {
            label: TYPE_ACTIONS.sales_invoice.create,
            onClick: () => write("sales_invoice"),
          },
        }}
        footer={{
          count: countText(list.data, many),
          hint: <MoreRows list={list} />,
        }}
        testId="documents"
      >
        <DataTable<DocumentRow>
          label={term("document.plural")}
          rows={rows}
          getRowKey={(row) => row.id}
          onRowActivate={(row) =>
            navigation.navigate(
              row.state === "draft"
                ? { view: "document-edit", id: row.id }
                : { view: "document", id: row.id }
            )
          }
          columns={isDispatches ? [tick, ...columns] : columns}
          {...(isDispatches && ticked.length > 0
            ? {
                bulkBar: (
                  <>
                    <span>{`${String(ticked.length)} irsaliye seçildi`}</span>
                    <WriteButton
                      type="button"
                      variant={UIVariant.SECONDARY}
                      onClick={() => invoiceTicked()}
                    >
                      Seçilenleri faturala
                    </WriteButton>
                    <WriteButton
                      isWrite={false}
                      type="button"
                      variant={UIVariant.SECONDARY}
                      onClick={() =>
                        printMerged(
                          ticked.map((record) => ({
                            output: OUTPUT.despatch,
                            record,
                          }))
                        )
                      }
                    >
                      Seçilenleri yazdır
                    </WriteButton>
                  </>
                ),
              }
            : {})}
        />
      </ListPage>
      {isFilterOpen && definition !== undefined ? (
        <FilterDialog
          definition={definition}
          only={
            isDispatches ? FILTERS.filter((id) => id !== "type") : [...FILTERS]
          }
          values={filters}
          onClose={() => setFilterOpen(false)}
          onApply={(next) => {
            setFilters(next);
            setFilterOpen(false);
          }}
        />
      ) : null}
    </>
  );
};

export { DocumentsPage };
