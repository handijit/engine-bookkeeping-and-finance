import { EXEMPTION_FIELD } from "@handijitcom/domain-commercial-document";
import { PRODUCT_FIELDS, SYSTEM_UNITS } from "@handijitcom/domain-product";
import { defineRecord } from "@handijitcom/engine-kit";
import { WITHHOLDINGS } from "@handijitcom/tr-codes";

/** What wrote a movement of the stock, as the product's page names it. */
type StockLineSource = {
  readonly label: string;
  readonly movement: string;
  /** Written by hand and not taken back yet (`catalog.stock.reverse`). */
  readonly canReverse: boolean;
};

/** What a card is: goods kept in stock, or a service. */
const PRODUCT_KINDS = Object.freeze([
  { value: "stock", label: "Ürün" },
  { value: "service", label: "Hizmet" },
] as const);

const UNIT_OPTIONS = Object.freeze(
  SYSTEM_UNITS.map(({ name, symbol }) => ({ value: symbol, label: name }))
);

/** The VAT withholding codes in force (GİB), each with its share. */
const WITHHOLDING_OPTIONS = Object.freeze(
  WITHHOLDINGS.filter(({ validTo }) => validTo === null).map(
    ({ code, denominator, numerator, title }) => ({
      value: code,
      label: `${code} · ${title} (${String(numerator)}/${String(denominator)})`,
    })
  )
);

const WAREHOUSE_KINDS = Object.freeze([
  { value: "store", label: "Mağaza" },
  { value: "warehouse", label: "Depo" },
] as const);

/** Ürün ya da hizmet (`catalog.product`): a `domain-product` card with one variant. */
const PRODUCT = defineRecord({
  id: "product",
  module: "catalog",
  class: "main",
  channel: "catalog.product",
  terms: { one: "product", many: "product.plural" },
  fields: {
    name: PRODUCT_FIELDS.name,
    kind: { ...PRODUCT_FIELDS.kind, options: PRODUCT_KINDS },
    code: PRODUCT_FIELDS.code,
    group: PRODUCT_FIELDS.group,
    unit: { ...PRODUCT_FIELDS.unit, options: UNIT_OPTIONS },
    sale_price: { ...PRODUCT_FIELDS.sale_price, label: { term: "salePrice" } },
    purchase_price: {
      ...PRODUCT_FIELDS.purchase_price,
      label: { term: "purchasePrice" },
    },
    vat_rate: PRODUCT_FIELDS.vat_rate,
    exemption: EXEMPTION_FIELD,
    withholding: {
      kind: "choice",
      label: "KDV tevkifatı",
      options: WITHHOLDING_OPTIONS,
      help: "Tevkifatlı satılan üründe ya da hizmette seçin.",
    },
    barcode: PRODUCT_FIELDS.barcode,
    brand: PRODUCT_FIELDS.brand,
    track_stock: {
      kind: "boolean",
      label: "Stok takibi",
      default: true,
      help: "Kapalıysa stok miktarı tutulmaz; hizmette her zaman kapalıdır.",
    },
    critical: {
      kind: "number",
      label: "Kritik seviye",
      scale: "qty4",
      min: 0,
      visibleWhen: { field: "track_stock", is: true },
    },
    opening_stock: {
      kind: "number",
      label: "Açılış stoğu",
      scale: "qty4",
      min: 1,
      help: "Yalnız yeni üründe: eldeki miktar.",
    },
    active: PRODUCT_FIELDS.active,
    on_hand: PRODUCT_FIELDS.on_hand,
    group_name: { kind: "text", label: "Grup", readOnly: true },
    is_critical: { kind: "boolean", label: "Kritik", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "group", sortable: false },
      { field: "on_hand", sortable: false },
      { field: "sale_price" },
      { field: "critical", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      { id: "group", label: "Grup", field: "group", kind: "ref" },
      {
        id: "critical",
        label: "Kritik altı",
        field: "is_critical",
        kind: "boolean",
      },
      {
        id: "active",
        label: "Yalnız kullanımdakiler",
        field: "active",
        kind: "boolean",
      },
    ],
  },
  import: {
    key: "code",
    headers: {
      name: ["Ürün adı", "Stok adı", "Malzeme adı", "Hizmet adı"],
      code: ["Stok kodu", "Ürün kodu", "Kod"],
      group: ["Kategori", "Stok grubu"],
      sale_price: ["Satış fiyatı", "Fiyat"],
      purchase_price: ["Alış fiyatı", "Maliyet"],
      vat_rate: ["KDV", "KDV %", "KDV oranı"],
      opening_stock: ["Açılış miktarı", "Miktar", "Stok miktarı"],
      critical: ["Minimum stok", "Kritik stok"],
    },
    duplicates: ["barcode"],
  },
  export: {
    columns: [
      "code",
      "barcode",
      "name",
      "kind",
      "group",
      "brand",
      "unit",
      "vat_rate",
      "sale_price",
      "purchase_price",
      "critical",
      "on_hand",
    ],
  },
});

/** Ürün grubu (`catalog.group`): Ürünler › Gruplar. */
const PRODUCT_GROUP = defineRecord({
  id: "product_group",
  module: "catalog",
  class: "main",
  channel: "catalog.group",
  terms: { one: "productGroup", many: "productGroup.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Grup adı",
      required: true,
      search: true,
      maxLength: 60,
    },
    parent: {
      kind: "ref",
      label: "Üst grup",
      record: "product_group",
      display: "name",
      table: "product_group",
    },
    product_count: { kind: "integer", label: "Ürün", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "parent", sortable: false },
      { field: "product_count", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
  },
});

/** Depo (`catalog.warehouse`): Ürünler › Depolar. */
const WAREHOUSE = defineRecord({
  id: "warehouse",
  module: "catalog",
  class: "main",
  channel: "catalog.warehouse",
  terms: { one: "warehouse", many: "warehouse.plural" },
  fields: {
    code: { kind: "code", label: "Kod", search: true },
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 60,
    },
    kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "warehouse",
      options: WAREHOUSE_KINDS,
    },
    value: {
      kind: "number",
      label: "Stok değeri",
      scale: "kurus",
      readOnly: true,
    },
  },
  title: "name",
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "kind", sortable: false },
      { field: "value", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
  },
});

export type { StockLineSource };
export {
  PRODUCT,
  PRODUCT_GROUP,
  PRODUCT_KINDS,
  WAREHOUSE,
  WAREHOUSE_KINDS,
  WITHHOLDING_OPTIONS,
};
