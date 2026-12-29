import { formatQuantity, parseQuantity } from "@handijitcom/app-kit";
import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import type { Load } from "@handijitcom/app-kit/program-react";
import {
  EditableGrid,
  LeaveQuestion,
  ListPage,
  useNavigation,
  useTabState,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { ConfirmDialog, Field, Select, toast } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { useBooks, useRevision } from "../kit";
import type { Page } from "../kit";
import type { Route } from "../routes";

type SheetRow = {
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly barcode: string | null;
  readonly on_hand: number;
};
type Sheet = { readonly warehouse: string; readonly rows: readonly SheetRow[] };
type Named = { readonly id: string; readonly name: string };

const ALL = "";
const folded = (text: string): string => text.toLocaleLowerCase("tr-TR");

/** Stok sayımı: what is on the shelf is typed beside what the program says; differences post. */
const CountPage: FC = () => {
  const { call, term } = useBooks();
  const navigation = useNavigation<Route>();
  const [warehouse, setWarehouse] = useState<string | null>(null);
  const [group, setGroup] = useState(ALL);
  const [search, setSearch] = useTabState("search", "");
  const [counted, setCounted] = useState<Readonly<Record<string, number>>>({});
  const [revision, reload] = useRevision();
  const [dialog, setDialog] = useState<"scope" | "apply" | null>(null);
  const isCounting = Object.keys(counted).length > 0;
  const places = useLoad(async () => {
    const [warehouses, groups] = await Promise.all([
      call<Page<Named>>("catalog.warehouse:list", { limit: 200 }),
      call<Page<Named>>("catalog.group:list", { limit: 200 }),
    ]);
    return { warehouses: warehouses.rows, groups: groups.rows };
  }, []);
  const sheet = useLoad(
    () =>
      call<Sheet>("catalog.count.sheet", {
        ...(warehouse === null ? {} : { warehouse }),
        group: group === ALL ? null : group,
      }),
    [warehouse, group, revision]
  );
  // Another warehouse's sheet stays with the load meanwhile: nothing is counted on it.
  const isOther = warehouse !== null && sheet.data?.warehouse !== warehouse;
  const rows = isOther ? [] : (sheet.data?.rows ?? []);
  const wanted = folded(search.trim());
  const shown =
    wanted === ""
      ? rows
      : rows.filter(
          ({ barcode, code, name }) =>
            folded(name).includes(wanted) ||
            folded(code).includes(wanted) ||
            barcode === search.trim()
        );
  const quantity = (value: number, unit = ""): string =>
    formatQuantity(value as never, 3, unit);
  const done = rows.filter(({ product }) => product in counted);
  const differences = done.filter(
    ({ on_hand, product }) => counted[product] !== on_hand
  );
  const place = places.data?.warehouses.find(
    ({ id }) => id === (warehouse ?? sheet.data?.warehouse)
  );
  const apply = async (): Promise<void> => {
    setDialog(null);
    try {
      const result = await call<{
        surplus: number;
        shortage: number;
        same: number;
      }>("catalog.count.apply", {
        warehouse: sheet.data?.warehouse,
        rows: done.map(({ on_hand, product }) => ({
          product,
          on_hand,
          counted: counted[product],
        })),
      });
      // What was counted in another group is not written yet: it stays.
      setCounted((all) =>
        Object.fromEntries(
          Object.entries(all).filter(
            ([product]) => !done.some((row) => row.product === product)
          )
        )
      );
      reload();
      toast.success(
        `Sayım yazıldı: ${String(result.surplus)} fazla, ${String(result.shortage)} eksik, ${String(result.same)} aynı.`
      );
    } catch (error) {
      toast.error(sayError(error));
      reload();
    }
  };
  return (
    <>
      <ListPage
        title="Stok sayımı"
        subtitle={[
          place?.name,
          group === ALL
            ? "Bütün gruplar"
            : places.data?.groups.find(({ id }) => id === group)?.name,
        ]
          .filter(Boolean)
          .join(" · ")}
        primaryAction={{
          label: "Sayımı yaz",
          isWrite: true,
          onClick: () => {
            if (done.length === 0)
              toast.info("Önce saydığınız ürünlerin miktarını yazın.");
            else setDialog("apply");
          },
        }}
        moreActions={[
          {
            id: "products",
            label: `${term("product.plural")} listesine dön`,
            onSelect: () => navigation.navigate({ view: "products" }),
          },
        ]}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Barkod okutun ya da ad, kod yazın",
        }}
        onOpenFilter={() => setDialog("scope")}
        isLoading={sheet.isLoading && (sheet.data === null || isOther)}
        error={sheet.error}
        onRetry={sheet.reload}
        isEmpty={shown.length === 0}
        isFiltered={wanted !== "" || group !== ALL}
        onClearFilter={() => {
          setSearch("");
          setGroup(ALL);
        }}
        empty={{
          title: "Sayılacak ürün yok.",
          description: "Stok takibi açık ürünler burada listelenir.",
          action: {
            label: term("product.plural"),
            onClick: () => navigation.navigate({ view: "products" }),
          },
        }}
        footer={{
          count: `${String(done.length)} / ${String(rows.length)} ürün sayıldı`,
          hint:
            differences.length === 0
              ? "Yalnız miktarını yazdığınız ürünler sayılmış olur."
              : `${String(differences.length)} üründe fark var`,
        }}
        testId="count"
      >
        <EditableGrid<SheetRow>
          label="Stok sayımı"
          rows={shown}
          rowKey={(row) => row.product}
          enterMoves="down"
          onChange={(changes) => {
            setCounted((all) => {
              const next = { ...all };
              for (const { rowKey, value } of changes)
                if (value === null) delete next[rowKey];
                else next[rowKey] = value as number;
              return next;
            });
          }}
          columns={[
            {
              key: "name",
              label: term("product"),
              width: "minmax(200px, 1fr)",
              isRowHeader: true,
              render: (row) => row.name,
            },
            {
              key: "code",
              label: "Kod",
              width: "130px",
              render: (row) => row.code,
            },
            {
              key: "on_hand",
              label: "Programdaki",
              width: "150px",
              align: "end",
              render: (row) => quantity(row.on_hand, row.unit),
            },
            {
              key: "counted",
              label: "Sayılan",
              width: "150px",
              align: "end",
              render: (row) =>
                row.product in counted
                  ? quantity(counted[row.product] as number, row.unit)
                  : "",
              edit: {
                text: (row) =>
                  row.product in counted
                    ? quantity(counted[row.product] as number)
                    : "",
                parse: (text) => {
                  if (text.trim() === "") return { value: null };
                  const value = parseQuantity(text);
                  return value === null || value < 0
                    ? { error: "Saydığınız miktarı sayı olarak yazın." }
                    : { value };
                },
              },
            },
            {
              key: "difference",
              label: "Fark",
              width: "130px",
              align: "end",
              render: (row) => {
                const value = counted[row.product];
                if (value === undefined) return "";
                const difference = value - row.on_hand;
                return difference === 0
                  ? "Aynı"
                  : `${difference > 0 ? "+" : "−"}${quantity(Math.abs(difference), row.unit)}`;
              },
            },
          ]}
        />
      </ListPage>
      <LeaveQuestion isDirty={isCounting} />
      {dialog === "scope" ? (
        <ScopeDialog
          warehouses={places.data?.warehouses ?? []}
          groups={places.data?.groups ?? []}
          warehouse={sheet.data?.warehouse ?? ""}
          group={group}
          isCounting={isCounting}
          reads={[places, sheet]}
          onClose={() => setDialog(null)}
          onApply={(next) => {
            setDialog(null);
            if (next.warehouse !== sheet.data?.warehouse) setCounted({});
            setWarehouse(next.warehouse);
            setGroup(next.group);
          }}
        />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "apply"}
        onClose={() => setDialog(null)}
        kind="neutral"
        title="Sayım yazılsın mı?"
        description={
          differences.length === 0
            ? `${String(done.length)} ürün sayıldı, fark yok.`
            : `${String(done.length)} ürün sayıldı; ${String(differences.length)} üründe stok, sayılan miktara getirilir.`
        }
        confirmLabel="Sayımı yaz"
        onConfirm={apply}
      />
    </>
  );
};

type ScopeDialogProps = {
  readonly warehouses: readonly Named[];
  readonly groups: readonly Named[];
  readonly warehouse: string;
  readonly group: string;
  readonly isCounting: boolean;
  readonly reads: readonly Load<unknown>[];
  readonly onClose: () => void;
  readonly onApply: (scope: { warehouse: string; group: string }) => void;
};

/** Which warehouse is counted, and which group of goods. */
const ScopeDialog: FC<ScopeDialogProps> = ({
  warehouses,
  groups,
  isCounting,
  reads,
  onClose,
  onApply,
  ...start
}) => {
  const [chosen, setWarehouse] = useState<string | null>(null);
  const warehouse = chosen ?? start.warehouse;
  const [group, setGroup] = useState(start.group);
  return (
    <WriteFormDialog
      isOpen
      isWrite={false}
      onClose={onClose}
      title="Süz"
      submitLabel="Uygula"
      onSubmit={() => onApply({ warehouse, group })}
      reads={reads}
      {...(isCounting && warehouse !== start.warehouse
        ? {
            footerNote: "Depo değişince yazdığınız sayımlar silinir.",
          }
        : {})}
    >
      <Field label="Depo">
        {(field) => (
          <Select
            {...field}
            label="Depo"
            value={warehouse}
            onChange={setWarehouse}
            options={warehouses.map(({ id, name }) => ({
              value: id,
              label: name,
            }))}
          />
        )}
      </Field>
      <Field label="Ürün grubu">
        {(field) => (
          <Select
            {...field}
            label="Ürün grubu"
            value={group}
            onChange={setGroup}
            options={[
              { value: ALL, label: "Tümü" },
              ...groups.map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
        )}
      </Field>
    </WriteFormDialog>
  );
};

export { CountPage };
