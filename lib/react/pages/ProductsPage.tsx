import { formatPrice, formatQuantity } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
  useProgramRecordCells,
  useVatRateHint,
} from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  useLanding,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import { DataTable, RecordLink, StatusBadge } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import { useState } from "react";
import type { FC, ReactNode } from "react";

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
import { filledColumns } from "../parts/cells";
import { ProductGroupList, WarehouseList } from "../parts/lists";
import type { ProductsTab, Route } from "../routes";

type ProductRow = {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly kind: string;
  readonly unit: string;
  readonly brand: string | null;
  readonly sale_price: number | null;
  readonly on_hand: number | null;
  readonly critical: number | null;
  readonly is_critical: boolean;
  readonly track_stock: boolean;
  readonly barcode: string | null;
  readonly purchase_price: number | null;
  readonly group_name: string | null;
};

/** The tabs of Ürünler with the filters each lists by. */
const TABS: readonly {
  readonly id: ProductsTab;
  readonly label: string;
  readonly filters: Filters;
}[] = [
  { id: "goods", label: "Ürünler", filters: { kind: ["stock"] } },
  { id: "services", label: "Hizmetler", filters: { kind: ["service"] } },
  { id: "critical", label: "Kritik stok", filters: { critical: true } },
  { id: "all", label: "Tümü", filters: {} },
];

/** The small lists of the page, after the states (TASARIM section 2). */
const PANELS: readonly {
  readonly id: ProductsTab;
  readonly label: string;
  readonly content: ReactNode;
}[] = [
  { id: "groups", label: "Gruplar", content: <ProductGroupList /> },
  { id: "warehouses", label: "Depolar", content: <WarehouseList /> },
];

const FILTERS = ["group", "active"] as const;

const NEW_GOODS = [
  "name",
  "barcode",
  "unit",
  "sale_price",
  "purchase_price",
  "vat_rate",
  "exemption",
  "opening_stock",
] as const;
const NEW_SERVICE = [
  "name",
  "unit",
  "sale_price",
  "vat_rate",
  "exemption",
  "withholding",
] as const;

/** Ürünler (ListPage): goods, services and what fell under its critical level. */
const ProductsPage: FC<{ readonly tab?: ProductsTab }> = ({
  tab = "goods",
}) => {
  const { call, recordOf, term } = useBooks();
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const [search, setSearch] = useTabState("search", "");
  const settled = useSettled(search);
  const [filters, setFilters] = useTabState<Filters>("filters", {});
  const [sort, setSort] = useState({ field: "name", direction: "asc" });
  const [dialog, setDialog] = useState<"new" | "filter" | null>(null);
  const [revision, reload] = useRevision();
  const isService = tab === "services";
  const panel = PANELS.find(({ id }) => id === tab);
  const own = TABS.find(({ id }) => id === tab)?.filters ?? {};
  const counts = useLoad(async () => {
    const totals = await Promise.all(
      TABS.map(({ filters: of }) =>
        call<Page<unknown>>("catalog.product:list", { filters: of, limit: 1 })
      )
    );
    return Object.fromEntries(
      TABS.map(({ id }, index) => [id, totals[index]?.total ?? 0])
    ) as Record<ProductsTab, number>;
  }, [revision]);
  const list = useList<ProductRow>(
    panel === undefined ? "catalog.product:list" : null,
    {
      ...(settled.trim() === "" ? {} : { search: settled.trim() }),
      filters: { ...filters, ...own },
      sort,
    },
    revision
  );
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
  const quantity = (value: number | null, unit: string): string =>
    value === null ? "" : formatQuantity(value as never, 3, unit);
  const price = (value: number | null): string =>
    value === null ? "" : `${formatPrice(value as never)} TL`;
  const cells = useProgramRecordCells<ProductRow>("product", {
    onChanged: reload,
  });
  const vatHint = useVatRateHint();
  const open = ({ id }: ProductRow): void =>
    navigation.navigate({ view: "product", id });
  const columns: DataTableColumn<ProductRow>[] = [
    {
      key: "name",
      label: isService ? "Hizmet" : term("product"),
      isAlwaysVisible: true,
      ...sorted("name"),
      readOnly: "page",
      render: (row) => (
        <RecordLink onOpen={() => open(row)}>{row.name}</RecordLink>
      ),
    },
    ...(isService
      ? []
      : ([
          {
            key: "on_hand",
            label: "Stok",
            isNumeric: true,
            isAlwaysVisible: true,
            readOnly: "computed",
            render: (row) =>
              !row.track_stock ? (
                ""
              ) : row.is_critical ? (
                <StatusBadge tone="danger">
                  {quantity(row.on_hand, row.unit)}
                </StatusBadge>
              ) : (
                quantity(row.on_hand, row.unit)
              ),
          },
          {
            key: "critical",
            label: "Kritik seviye",
            isNumeric: true,
            ...cells("critical"),
            render: (row) => quantity(row.critical, row.unit),
          },
        ] satisfies DataTableColumn<ProductRow>[])),
    {
      key: "sale_price",
      label: term("salePrice"),
      isMoney: true,
      ...sorted("sale_price"),
      ...cells("sale_price"),
      render: (row) => price(row.sale_price),
    },
    {
      key: "purchase_price",
      label: term("purchasePrice"),
      isMoney: true,
      ...cells("purchase_price"),
      render: (row) => price(row.purchase_price),
    },
    {
      key: "group_name",
      label: "Grup",
      readOnly: "page",
      render: (row) => row.group_name ?? "",
    },
    {
      key: "brand",
      label: "Marka",
      ...cells("brand"),
      render: (row) => row.brand ?? "",
    },
    {
      key: "barcode",
      label: "Barkod",
      ...cells("barcode"),
      render: (row) => row.barcode ?? "",
    },
    {
      key: "code",
      label: "Kod",
      ...sorted("code"),
      ...cells("code"),
      render: (row) => row.code,
    },
  ];
  const definition = recordOf("product");
  const one = isService ? "hizmet" : "ürün";
  const shown = list.data?.rows.length ?? 0;
  const isFiltered = settled.trim() !== "" || isFiltering(filters);
  const add = { label: `Yeni ${one}`, onClick: () => setDialog("new") };
  return (
    <>
      <ListPage
        title={term("product.plural")}
        {...(panel === undefined ? { primaryAction: add } : {})}
        moreActions={[
          {
            id: "count",
            label: "Stok sayımı",
            onSelect: () => navigation.navigate({ view: "count" }),
          },
          {
            id: "import",
            label: "Excel'den aktar",
            onSelect: () => navigation.navigate({ view: "import" }),
          },
        ]}
        tabs={{
          items: [
            ...TABS.map(({ id, label }) => ({
              id,
              label,
              count: counts.data?.[id] ?? 0,
            })),
            ...PANELS.map(({ id, label }) => ({ id, label })),
          ],
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            navigation.replace({ view: "products", tab: id as ProductsTab });
          },
        }}
        {...(panel === undefined ? {} : { panel: panel.content })}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ad, kod, barkod ya da marka",
        }}
        onOpenFilter={() => setDialog("filter")}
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
          tab === "critical"
            ? {
                title: "Kritik seviyenin altında ürün yok.",
                description:
                  "Ürünün sayfasında kritik seviye belirleyin; stoğu altına düşünce burada görünür.",
              }
            : {
                title: `Henüz ${one} yok.`,
                description: "İlk kaydı ekleyin ya da Excel dosyanızdan alın.",
                action: add,
              }
        }
        footer={{
          count: countText(list.data, one),
          hint: <MoreRows list={list} />,
        }}
        testId="products"
      >
        <DataTable<ProductRow>
          label={term("product.plural")}
          rows={list.data?.rows ?? []}
          getRowKey={(row) => row.id}
          onRowActivate={open}
          onSort={(field, direction) =>
            setSort({
              field,
              direction: direction === "ascending" ? "asc" : "desc",
            })
          }
          columns={filledColumns(
            list.data?.rows ?? [],
            ["group_name"],
            columns
          )}
        />
      </ListPage>
      {dialog === "new" ? (
        <ProgramRecordDialog
          record="product"
          title={`Yeni ${one}`}
          fields={isService ? NEW_SERVICE : NEW_GOODS}
          more={
            isService
              ? ["vat_rate", "exemption", "withholding"]
              : ["vat_rate", "exemption"]
          }
          {...(vatHint === undefined ? {} : { hints: { vat_rate: vatHint } })}
          initial={{ kind: isService ? "service" : "stock" }}
          onClose={() => setDialog(null)}
          onSaved={(row) => {
            setDialog(null);
            reload();
            land({ view: "product", id: row.id as string });
          }}
        />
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

export { ProductsPage };
