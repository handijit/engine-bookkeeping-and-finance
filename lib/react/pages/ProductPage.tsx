import {
  ProgramRecordDialog,
  sayError,
  useLoad,
  useVatRateHint,
} from "@handijitcom/app-kit/program-react";
import {
  RecordPage,
  useLanding,
  useNavigation,
  useReadOnly,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import type { ProductId, ProductVat } from "@handijitcom/domain-product";
import type {
  StockItemView,
  StockLabel,
  WarehouseId,
} from "@handijitcom/domain-stock";
import { StockItemPage } from "@handijitcom/domain-stock/react";
import type { StockItemApi } from "@handijitcom/domain-stock/react";
import type { StockLineSource } from "@handijitcom/engine-bookkeeping-and-finance";
import {
  ConfirmDialog,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  QuantityInput,
  ReadOnlyValue,
  Select,
  toast,
} from "@handijitcom/ui";
import { useMemo, useState } from "react";
import type { FC } from "react";

import { useAct, useBooks, useRevision } from "../kit";
import type { Page } from "../kit";
import type { Route } from "../routes";

type Warehouse = { readonly id: string; readonly name: string };
type Product = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: string;
  readonly exemption: string | null;
  readonly vat: { readonly sale: ProductVat };
};

const GOODS = [
  "name",
  "code",
  "barcode",
  "brand",
  "group",
  "unit",
  "active",
] as const;
const PRICES = [
  "sale_price",
  "purchase_price",
  "vat_rate",
  "exemption",
  "withholding",
  "track_stock",
] as const;

type OutDialogProps = {
  readonly item: StockItemView;
  readonly warehouses: readonly Warehouse[];
  readonly isTransfer: boolean;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** Stock leaving by hand: gone (broken, used), or carried to another warehouse. */
const OutDialog: FC<OutDialogProps> = ({
  item,
  warehouses,
  isTransfer,
  onClose,
  onSaved,
}) => {
  const { call } = useBooks();
  const [first, second] = warehouses;
  const [quantity, setQuantity] = useState<number | null>(null);
  const [from, setFrom] = useState(first?.id ?? "");
  const [to, setTo] = useState(second?.id ?? "");
  const [note, setNote] = useState("");
  const [isTouched, setTouched] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isMissing = quantity === null || quantity <= 0;
  const isSame = isTransfer && from === to;
  const options = warehouses.map(({ id, name }) => ({
    value: id,
    label: name,
  }));
  const save = async (): Promise<void> => {
    setTouched(true);
    if (isMissing || isSame) return;
    setSaving(true);
    setProblem(null);
    try {
      await call(isTransfer ? "catalog.stock.transfer" : "catalog.stock.out", {
        product: item.id,
        quantity,
        note: note.trim(),
        ...(isTransfer ? { from, to } : { warehouse: from }),
      });
      toast.success(
        isTransfer ? "Ürün öteki depoya aktarıldı." : "Stok çıkışı kaydedildi."
      );
      onSaved();
    } catch (error) {
      setProblem(sayError(error));
    } finally {
      setSaving(false);
    }
  };
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${isTransfer ? "Depolar arası aktar" : "Stok çıkışı"} · ${item.name}`}
      submitLabel="Kaydet"
      onSubmit={save}
      isSubmitting={isSaving}
      isDirty={quantity !== null || note !== ""}
      error={problem ?? undefined}
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field
            label="Miktar"
            isRequired
            {...(isTouched && isMissing ? { error: "Miktarı yazın." } : {})}
          >
            {(field) => (
              <QuantityInput
                {...field}
                unitDigits={3}
                unit={item.unit}
                value={quantity}
                onChange={setQuantity}
              />
            )}
          </Field>
        </FormGridItem>
        {warehouses.length < 2 ? null : (
          <FormGridItem span={12}>
            <Field label={isTransfer ? "Çıkan depo" : "Depo"}>
              {(field) => (
                <Select
                  {...field}
                  label={isTransfer ? "Çıkan depo" : "Depo"}
                  value={from}
                  onChange={setFrom}
                  options={options}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        {isTransfer ? (
          <FormGridItem span={12}>
            <Field
              label="Giren depo"
              {...(isTouched && isSame
                ? { error: "Başka bir depo seçin." }
                : {})}
            >
              {(field) => (
                <Select
                  {...field}
                  label="Giren depo"
                  value={to}
                  onChange={setTo}
                  options={options}
                />
              )}
            </Field>
          </FormGridItem>
        ) : null}
        <FormGridItem span={12}>
          <Field label="Not">
            {(field) => (
              <Input
                {...field}
                maxLength={200}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

type ProductPageProps = { readonly id: string; readonly tab?: string };

/** A product or a service: its card, its stock and every movement with what wrote it. */
const ProductPage: FC<ProductPageProps> = ({ id, tab = "summary" }) => {
  const { call, show, term } = useBooks();
  const act = useAct();
  const readOnly = useReadOnly();
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const [revision, reload] = useRevision();
  const [dialog, setDialog] = useState<
    "card" | "prices" | "out" | "transfer" | "remove" | null
  >(null);
  const [undoing, setUndoing] = useState<StockLineSource | null>(null);
  const load = useLoad(async () => {
    const [product, warehouses] = await Promise.all([
      call<Product>("catalog.product:get", id),
      call<Page<Warehouse>>("catalog.warehouse:list", { limit: 200 }),
    ]);
    const { item } = {
      item: await call<StockItemView>("catalog.stock.view", { product: id }),
    };
    return { product, item, warehouses: warehouses.rows };
  }, [id, revision]);
  const api = useMemo(
    (): StockItemApi<StockLineSource> => ({
      view: (input) => call("catalog.stock.view", input),
      movements: (query) => call("catalog.stock.movements", query),
      enter: (input) => call("catalog.stock.enter", input),
      settings: ({ product, critical = null }) =>
        call("catalog.stock.settings", { product, critical }),
      itemLabel: (input) => call("catalog.stock.label", input),
    }),
    [call]
  );
  const back = {
    label: term("product.plural"),
    onClick: () => navigation.navigate({ view: "products" }),
  };
  const { data } = load;
  const vatHint = useVatRateHint(data?.product.vat.sale);
  if (data === null)
    return (
      <RecordPage
        title={term("product")}
        back={back}
        tabs={[]}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
      />
    );
  const { item, product, warehouses } = data;
  const close = (): void => setDialog(null);
  const saved = (): void => {
    close();
    reload();
  };
  return (
    <>
      <StockItemPage<StockLineSource>
        product={id as ProductId}
        api={api}
        warehouses={warehouses.map(({ id: key, name }) => ({
          id: key as WarehouseId,
          name,
        }))}
        back={back}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "product", id, tab: next })
        }
        revision={revision}
        // Beside "KDV %0": why, by its code alone.
        summary={() =>
          product.exemption === null ? null : (
            <FormGridItem span={4}>
              <ReadOnlyValue
                label="KDV istisna kodu"
                value={product.exemption}
              />
            </FormGridItem>
          )
        }
        onEdit={() => setDialog("card")}
        onShowLabel={(label: StockLabel) => show(label)}
        onOpenDocument={(source) => {
          if (source.canReverse && readOnly === null) setUndoing(source);
          else
            toast.info(
              `${source.label} satırı buradan geri alınmaz; gerekirse sayımla düzeltin.`
            );
        }}
        actions={() => [
          {
            id: "prices",
            label: "Fiyat ve vergi",
            onSelect: () => setDialog("prices"),
          },
          ...(item.tracksStock
            ? [
                {
                  id: "out",
                  label: "Stok çıkışı",
                  onSelect: () => setDialog("out"),
                },
                ...(warehouses.length < 2
                  ? []
                  : [
                      {
                        id: "transfer",
                        label: "Depolar arası aktar",
                        onSelect: () => setDialog("transfer"),
                      },
                    ]),
              ]
            : []),
          { id: "remove", label: "Sil", onSelect: () => setDialog("remove") },
        ]}
      />
      {dialog === "card" || dialog === "prices" ? (
        <ProgramRecordDialog
          record="product"
          title={dialog === "card" ? "Bilgileri düzenle" : "Fiyat ve vergi"}
          row={product}
          fields={
            dialog === "card"
              ? GOODS
              : product.kind === "service"
                ? PRICES.filter((field) => field !== "track_stock")
                : PRICES
          }
          {...(dialog === "card"
            ? {}
            : {
                more: ["vat_rate", "exemption", "withholding"],
                ...(vatHint === undefined
                  ? {}
                  : { hints: { vat_rate: vatHint } }),
              })}
          onClose={close}
          onSaved={saved}
        />
      ) : null}
      {dialog === "out" || dialog === "transfer" ? (
        <OutDialog
          item={item}
          warehouses={warehouses}
          isTransfer={dialog === "transfer"}
          onClose={close}
          onSaved={saved}
        />
      ) : null}
      <ConfirmDialog
        isOpen={undoing !== null}
        onClose={() => setUndoing(null)}
        kind="warning"
        title="Stok hareketi geri alınsın mı?"
        description="Aynı miktar ters yönde yazılır; iki satır da listede kalır."
        confirmLabel="Hareketi geri al"
        onConfirm={async () => {
          const movement = undoing?.movement;
          setUndoing(null);
          if (
            await act(
              "catalog.stock.reverse",
              { movement },
              "Stok hareketi geri alındı."
            )
          )
            reload();
        }}
      />
      <ConfirmDialog
        isOpen={dialog === "remove"}
        onClose={close}
        kind="destructive"
        title={`${product.name} silinsin mi?`}
        description="Listelerden kalkar; geçmiş hareketleri raporlarda kalır."
        confirmLabel="Kaydı sil"
        onConfirm={async () => {
          close();
          if (
            await act(
              "catalog.product:remove",
              { id, version: product.version },
              `${product.name} silindi.`
            )
          )
            land({ view: "products" }, "replace");
        }}
      />
    </>
  );
};

export { ProductPage };
