import { seriesFields } from "@handijitcom/domain-commercial-document";
import { defineRecord } from "@handijitcom/engine-kit";

import { CURRENCY_FIELD, OWN_CURRENCY } from "../currency";

/** The documents of Faturalar, by what they are. */
const DOCUMENT_TYPES = Object.freeze([
  { value: "sales_invoice", label: "Satış faturası" },
  { value: "purchase_invoice", label: "Alış faturası" },
  { value: "sales_dispatch", label: "Satış irsaliyesi" },
  { value: "purchase_dispatch", label: "Alış irsaliyesi" },
  { value: "sales_return", label: "Satış iade faturası" },
  { value: "purchase_return", label: "Alış iade faturası" },
  { value: "freelance_receipt", label: "Serbest meslek makbuzu" },
  { value: "expense_voucher", label: "Gider pusulası" },
  { value: "proforma", label: "Proforma fatura" },
] as const);

type DocumentType = (typeof DOCUMENT_TYPES)[number]["value"];

/** The documents that open a debt to be paid: ours to collect, or the company's to pay. */
const DEBT_TYPES: readonly string[] = Object.freeze([
  "sales_invoice",
  "purchase_invoice",
  "freelance_receipt",
  "expense_voucher",
]);
/** The documents whose debt the customer owes. */
const COLLECTED_TYPES: readonly string[] = Object.freeze([
  "sales_invoice",
  "freelance_receipt",
]);
const DISPATCH_TYPES: readonly string[] = Object.freeze([
  "sales_dispatch",
  "purchase_dispatch",
]);
/** The days a dispatch is invoiced within (VUK 231/5). */
const INVOICE_WITHIN = 7;
/** The documents another side numbers: its own number is written on them. */
const SUPPLIER_TYPES: readonly string[] = Object.freeze([
  "purchase_invoice",
  "purchase_dispatch",
]);

/** Where a document stands; one without a debt of its own is only issued. */
const DOCUMENT_STATES = Object.freeze([
  { value: "draft", label: "Taslak" },
  { value: "issued", label: "Kesildi" },
  { value: "invoiced", label: "Faturalandı" },
  { value: "open", label: "Ödenmedi" },
  { value: "partial", label: "Kısmen ödendi" },
  { value: "overdue", label: "Gecikti" },
  { value: "paid", label: "Ödendi" },
  { value: "returned", label: "İade edildi" },
  { value: "cancelled", label: "İptal" },
] as const);

type DocumentState = (typeof DOCUMENT_STATES)[number]["value"];

/** Fatura, irsaliye ve öteki belgeler (`billing.document`): a document of `domain-commercial-document`. */
const DOCUMENT = defineRecord({
  id: "document",
  module: "billing",
  class: "main",
  channel: "billing.document",
  terms: { one: "document", many: "document.plural" },
  fields: {
    number: { kind: "text", label: "Belge no", readOnly: true },
    document_type: {
      kind: "choice",
      label: "Tür",
      options: DOCUMENT_TYPES,
      readOnly: true,
    },
    date: { kind: "date", label: "Tarih", required: true },
    due_date: { kind: "date", label: "Vade" },
    account: {
      kind: "ref",
      label: { term: "account" },
      record: "account",
      display: "name",
      table: "party_account",
      readOnly: true,
    },
    party_name: { kind: "text", label: "Cari adı", readOnly: true },
    note: { kind: "text", label: "Not", maxLength: 500 },
    currency: CURRENCY_FIELD,
    subtotal: {
      kind: "number",
      label: "KDV hariç",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    vat_total: {
      kind: "number",
      label: "KDV",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    payable: {
      kind: "number",
      label: "Tutar",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    open_amount: {
      kind: "number",
      label: "Kalan",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    paid: {
      kind: "number",
      label: "Ödenen",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    discount: {
      kind: "number",
      label: "İskonto",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    contents: { kind: "text", label: "Ne için", readOnly: true },
    phone: { kind: "phone", label: "Telefon", readOnly: true },
    /** The discount as it was said: an amount, or a share of the lines. */
    discount_amount: {
      kind: "number",
      label: "İskonto tutarı",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    discount_rate: {
      kind: "number",
      label: "İskonto oranı",
      scale: "pct2",
      readOnly: true,
    },
    state: {
      kind: "choice",
      label: "Durum",
      options: DOCUMENT_STATES,
      readOnly: true,
    },
    e_document_number: {
      kind: "text",
      label: "e-Belge no",
      readOnly: true,
    },
    lacks_e_document: {
      kind: "boolean",
      label: "e-Belge no girilmemiş",
      readOnly: true,
    },
    form_number: { kind: "text", label: "Matbu form no", readOnly: true },
    external_ref: {
      kind: "text",
      label: "Satıcının belge no",
      readOnly: true,
    },
  },
  title: "number",
  list: {
    columns: [
      { field: "number" },
      { field: "date" },
      { field: "party_name" },
      { field: "document_type", sortable: false },
      { field: "state", sortable: false },
      { field: "payable" },
      { field: "open_amount", sortable: false },
      { field: "e_document_number", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      { id: "type", label: "Tür", field: "document_type", kind: "choice" },
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      {
        id: "account",
        label: { term: "account" },
        field: "account",
        kind: "ref",
      },
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      {
        id: "no-e-document",
        label: "e-Belge no girilmemiş",
        field: "lacks_e_document",
        kind: "boolean",
      },
    ],
  },
  export: {
    columns: [
      "number",
      "document_type",
      "date",
      "due_date",
      "party_name",
      "phone",
      "contents",
      "currency",
      "subtotal",
      "vat_total",
      "discount",
      "payable",
      "paid",
      "open_amount",
      "state",
      "e_document_number",
      "form_number",
      "external_ref",
      "note",
    ],
  },
});

/** Belge serileri (`billing.series`): the letters each kind of document is numbered under. */
const SERIES = defineRecord({
  id: "series",
  module: "billing",
  class: "main",
  channel: "billing.series",
  terms: { one: "series", many: "series.plural" },
  fields: seriesFields({ types: DOCUMENT_TYPES }),
  title: "name",
  list: {
    columns: [
      { field: "prefix" },
      { field: "name" },
      { field: "document_type", sortable: false },
      { field: "is_default", sortable: false },
    ],
    defaultSort: { field: "prefix", direction: "asc" },
  },
});

export type { DocumentState, DocumentType };
export {
  COLLECTED_TYPES,
  DEBT_TYPES,
  DISPATCH_TYPES,
  DOCUMENT,
  DOCUMENT_STATES,
  DOCUMENT_TYPES,
  INVOICE_WITHIN,
  SERIES,
  SUPPLIER_TYPES,
};
