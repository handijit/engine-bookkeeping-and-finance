import { contactFields, contactFilters } from "@handijitcom/domain-party";
import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { ACCOUNT_CURRENCIES, CURRENCY_FIELD, OWN_CURRENCY } from "../currency";

/** What a cari is to the company. */
const ACCOUNT_KINDS = Object.freeze([
  { value: "customer", label: "Müşteri" },
  { value: "supplier", label: "Tedarikçi" },
  { value: "both", label: "Müşteri ve tedarikçi" },
  { value: "employee", label: "Personel" },
] as const);

/** The currencies a cari is kept in; an account holds one. */

/** Which way a movement writes the account. */
const MOVEMENT_SIDES = Object.freeze([
  { value: "debit", label: "Borç" },
  { value: "credit", label: "Alacak" },
] as const);

const PROMISE_STATUSES = Object.freeze([
  { value: "pending", label: "Bekliyor" },
  { value: "kept", label: "Tutuldu" },
  { value: "broken", label: "Tutulmadı" },
] as const);

/** The movements that keep a promise; the notebook's own credit line is one of them. */
const PROMISE_PAYING_KINDS: readonly string[] = Object.freeze([
  "collection",
  "cheque",
  "note",
  "transfer",
  "adjustment",
]);

const LETTER_RESPONSES = Object.freeze([
  { value: "pending", label: "Yanıt bekleniyor" },
  { value: "agreed", label: "Mutabık" },
  { value: "disagreed", label: "Mutabık değil" },
] as const);

const QUICK_TEXT_SCOPES = Object.freeze([
  { value: "party_movement", label: "Cari hareketi" },
  { value: "expense", label: "Gider" },
  { value: "collection", label: "Tahsilat" },
] as const);

const accountField = {
  kind: "ref",
  label: { term: "account" },
  record: "account",
  display: "name",
  table: "party_account",
  required: true,
} as const;

// How a contact likes to be reached and where it came from are asked nowhere in this program.
const UNASKED = ["preferred_channel", "source"];
const CARD_FIELDS = Object.fromEntries(
  Object.entries(
    contactFields({
      kinds: ACCOUNT_KINDS,
      currencies: ACCOUNT_CURRENCIES,
      opening: "both",
      terms: "rule",
      taxProfile: true,
      status: true,
      currency: true,
      tags: "tag",
      group: "contact_group",
    })
  ).filter(([field]) => !UNASKED.includes(field))
) as FieldMap;

const ACCOUNT_FIELDS: FieldMap = {
  ...CARD_FIELDS,
  tax_profile: {
    ...CARD_FIELDS["tax_profile"],
    help: "Nihai tüketici seçilirse senet emre yazılı basılmaz.",
  } as FieldMap[string],
  credit_limit: {
    ...CARD_FIELDS["credit_limit"],
    label: "Risk limiti",
  } as never,
  balance: { ...CARD_FIELDS["balance"], label: "Güncel borç" } as never,
  last_work: { kind: "text", label: "Son işlem", readOnly: true },
  group_name: { kind: "text", label: "Grup", readOnly: true },
  opening_rate: {
    kind: "number",
    label: "Devir kuru",
    scale: "rate6",
    min: 1,
    help: "Yalnız döviz carisinde: önceki borcun Türk lirası karşılığı bu kurla yazılır.",
  },
};

/**
 * Cari (`party.account`): a contact of `domain-party` with its account. "Önceki borcu" and "Önceki
 * borcumuz" are the two sides of the account's one devir.
 */
const ACCOUNT = defineRecord({
  id: "account",
  module: "party",
  class: "main",
  channel: "party.account",
  terms: { one: "account", many: "account.plural" },
  fields: ACCOUNT_FIELDS,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "kind", sortable: false },
      { field: "phone" },
      { field: "balance" },
      { field: "overdue" },
      { field: "last_movement" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: contactFilters([
      "kind",
      "status",
      "group",
      "tag",
      "currency",
      "debtor",
      "overdue",
      "over-limit",
      "last-movement",
    ]),
  },
  import: {
    headers: {
      name: ["Cari adı", "Ünvan", "Cari ünvanı", "Müşteri adı", "Firma"],
      kind: ["Cari türü", "Tip"],
      tax_number: ["Vergi no", "VKN", "TCKN", "TC kimlik no", "Vergi numarası"],
      tax_office: ["Vergi dairesi"],
      phone: ["Cep telefonu", "Tel", "GSM"],
      email: ["E-posta", "Mail"],
      opening_balance: ["Önceki borcu", "Borç bakiyesi", "Devir borç"],
      opening_payable: ["Önceki borcumuz", "Alacak bakiyesi", "Devir alacak"],
      credit_limit: ["Risk limiti", "Kredi limiti"],
    },
    duplicates: ["phone", "tax_number"],
  },
  export: {
    columns: [
      "name",
      "kind",
      "tax_number",
      "tax_office",
      "phone",
      "email",
      "address",
      "district",
      "city",
      "contact_group",
      "currency",
      "credit_limit",
      "balance",
      "overdue",
      "last_movement",
      "last_work",
    ],
  },
});

/** Cari hareketi (`party.movement`): a line of the ledger; never changed, only reversed. */
const MOVEMENT = defineRecord({
  id: "movement",
  module: "party",
  class: "main",
  channel: "party.movement",
  terms: { one: "movement", many: "movement.plural" },
  fields: {
    account: accountField,
    date: { kind: "date", label: "Tarih", required: true },
    side: {
      kind: "choice",
      label: "Borç ya da alacak",
      required: true,
      default: "debit",
      options: MOVEMENT_SIDES,
    },
    amount: {
      kind: "number",
      label: "Tutar",
      scale: "kurus",
      currency: OWN_CURRENCY,
      required: true,
      min: 1,
    },
    description: { kind: "text", label: "Açıklama", maxLength: 300 },
    due_date: { kind: "date", label: "Vade" },
    rate: {
      kind: "number",
      label: "Kur",
      scale: "rate6",
      min: 1,
      help: "Yalnız döviz carisinde.",
    },
    account_name: { kind: "text", label: "Cari adı", readOnly: true },
    currency: CURRENCY_FIELD,
    debit: {
      kind: "number",
      label: "Borç",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    credit: {
      kind: "number",
      label: "Alacak",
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
  },
  title: "description",
  list: {
    columns: [
      { field: "date" },
      { field: "account_name", sortable: false },
      { field: "description", sortable: false },
      { field: "debit", sortable: false },
      { field: "credit", sortable: false },
      { field: "open_amount", sortable: false },
    ],
    defaultSort: { field: "date", direction: "desc" },
    filters: [
      {
        id: "account",
        label: { term: "account" },
        field: "account",
        kind: "ref",
      },
      { id: "date", label: "Tarih", field: "date", kind: "date-range" },
      { id: "side", label: "Yön", field: "side", kind: "choice" },
    ],
  },
  import: {
    headers: {
      account: ["Cari", "Cari adı", "Ünvan"],
      date: ["Tarih", "İşlem tarihi"],
      side: ["Yön", "B/A", "Borç/Alacak"],
      amount: ["Tutar"],
      description: ["Açıklama"],
      due_date: ["Vade", "Vade tarihi"],
    },
  },
  export: {
    columns: [
      "date",
      "account_name",
      "description",
      "debit",
      "credit",
      "open_amount",
      "due_date",
      "currency",
    ],
  },
});

/** Ödeme sözü (`party.promise`): a note with the day (and the amount) the cari promised. */
const PROMISE = defineRecord({
  id: "promise",
  module: "party",
  class: "main",
  channel: "party.promise",
  terms: { one: "promise", many: "promise.plural" },
  fields: {
    account: accountField,
    promised_on: { kind: "date", label: "Söz tarihi", required: true },
    amount: {
      kind: "number",
      label: "Tutar",
      scale: "kurus",
      currency: OWN_CURRENCY,
      min: 1,
    },
    note: { kind: "text", label: "Not", maxLength: 300 },
    account_name: { kind: "text", label: "Cari adı", readOnly: true },
    currency: CURRENCY_FIELD,
    paid: {
      kind: "number",
      label: "Ödenen",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    status: {
      kind: "choice",
      label: "Durum",
      options: PROMISE_STATUSES,
      readOnly: true,
    },
  },
  title: "account_name",
  list: {
    columns: [
      { field: "account_name", sortable: false },
      { field: "promised_on" },
      { field: "amount", sortable: false },
      { field: "paid", sortable: false },
      { field: "status", sortable: false },
    ],
    defaultSort: { field: "promised_on", direction: "asc" },
    filters: [
      {
        id: "account",
        label: { term: "account" },
        field: "account",
        kind: "ref",
      },
      { id: "status", label: "Durum", field: "status", kind: "choice" },
      {
        id: "promised-on",
        label: "Söz tarihi",
        field: "promised_on",
        kind: "date-range",
      },
    ],
  },
  export: {
    columns: [
      "account_name",
      "promised_on",
      "amount",
      "paid",
      "status",
      "note",
    ],
  },
});

/** Mutabakat mektubu (`party.letter`): the balance asked about, and what the other side answered. */
const LETTER = defineRecord({
  id: "letter",
  module: "party",
  class: "main",
  channel: "party.letter",
  terms: { one: "letter", many: "letter.plural" },
  fields: {
    account: accountField,
    as_of: { kind: "date", label: "Mutabakat tarihi", required: true },
    account_name: { kind: "text", label: "Cari adı", readOnly: true },
    balance: {
      kind: "number",
      label: "Kalan borç",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    currency: CURRENCY_FIELD,
    response: {
      kind: "choice",
      label: "Yanıt",
      options: LETTER_RESPONSES,
      readOnly: true,
    },
    response_amount: {
      kind: "number",
      label: "Bildirilen bakiye",
      scale: "kurus",
      currency: OWN_CURRENCY,
      readOnly: true,
    },
    response_on: { kind: "date", label: "Yanıt tarihi", readOnly: true },
    response_note: { kind: "text", label: "Yanıt notu", readOnly: true },
  },
  title: "account_name",
  list: {
    columns: [
      { field: "account_name", sortable: false },
      { field: "as_of" },
      { field: "balance", sortable: false },
      { field: "response", sortable: false },
    ],
    defaultSort: { field: "as_of", direction: "desc" },
    filters: [
      {
        id: "account",
        label: { term: "account" },
        field: "account",
        kind: "ref",
      },
      { id: "response", label: "Yanıt", field: "response", kind: "choice" },
    ],
  },
});

/** Hazır açıklama (`party.quick-text`): a sentence with its shortcut, side and usual amount. */
const QUICK_TEXT = defineRecord({
  id: "quick_text",
  module: "party",
  class: "main",
  channel: "party.quick-text",
  terms: { one: "quickText", many: "quickText.plural" },
  fields: {
    text: {
      kind: "text",
      label: "Açıklama",
      required: true,
      search: true,
      maxLength: 120,
    },
    shortcut: {
      kind: "text",
      label: "Kısayol",
      search: true,
      maxLength: 16,
      help: "Hızlı harekette bu kısaltmayı yazmak açıklamayı getirir.",
    },
    scope: {
      kind: "choice",
      label: "Kullanıldığı yer",
      required: true,
      default: "party_movement",
      options: QUICK_TEXT_SCOPES,
    },
    side: {
      kind: "choice",
      label: "Borç ya da alacak",
      options: MOVEMENT_SIDES,
    },
    default_amount: {
      kind: "number",
      label: "Tutar",
      scale: "kurus",
      min: 1,
    },
    sort_order: { kind: "integer", label: "Sıra", default: 0, min: 0 },
  },
  title: "text",
  list: {
    columns: [
      { field: "text" },
      { field: "shortcut", sortable: false },
      { field: "side", sortable: false },
      { field: "default_amount", sortable: false },
    ],
    defaultSort: { field: "sort_order", direction: "asc" },
    filters: [
      {
        id: "scope",
        label: "Kullanıldığı yer",
        field: "scope",
        kind: "choice",
      },
    ],
  },
});

/** Cari grubu (`party.group`): Cariler › Gruplar. */
const CONTACT_GROUP = defineRecord({
  id: "contact_group",
  module: "party",
  class: "main",
  channel: "party.group",
  terms: { one: "contactGroup", many: "contactGroup.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Grup adı",
      required: true,
      search: true,
      maxLength: 60,
    },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }],
    defaultSort: { field: "name", direction: "asc" },
  },
});

const TAG_TONES = Object.freeze([
  { value: "neutral", label: "Gri" },
  { value: "ink", label: "Koyu" },
  { value: "info", label: "Mavi" },
  { value: "danger", label: "Kırmızı" },
] as const);

/** Etiket (`party.tag`): Cariler › Etiketler. */
const TAG = defineRecord({
  id: "tag",
  module: "party",
  class: "main",
  channel: "party.tag",
  terms: { one: "tag", many: "tag.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Etiket",
      required: true,
      search: true,
      maxLength: 40,
    },
    tone: {
      kind: "choice",
      label: "Renk",
      required: true,
      default: "neutral",
      options: TAG_TONES,
    },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "tone", sortable: false }],
    defaultSort: { field: "name", direction: "asc" },
  },
});

/** Yetkili (`party.person`): a person of the cari. */
const PERSON = defineRecord({
  id: "contact_person",
  module: "party",
  class: "main",
  channel: "party.person",
  terms: { one: "person", many: "person.plural" },
  fields: {
    account: accountField,
    name: { kind: "text", label: "Ad soyad", required: true, search: true },
    title: { kind: "text", label: "Görevi", maxLength: 100 },
    phone: { kind: "phone", label: "Telefon" },
    email: { kind: "email", label: "E-posta" },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "title", sortable: false },
      { field: "phone", sortable: false },
      { field: "email", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      {
        id: "account",
        label: { term: "account" },
        field: "account",
        kind: "ref",
      },
    ],
  },
});

export {
  ACCOUNT,
  ACCOUNT_CURRENCIES,
  ACCOUNT_KINDS,
  CONTACT_GROUP,
  LETTER,
  LETTER_RESPONSES,
  MOVEMENT,
  MOVEMENT_SIDES,
  PERSON,
  PROMISE,
  PROMISE_PAYING_KINDS,
  PROMISE_STATUSES,
  QUICK_TEXT,
  QUICK_TEXT_SCOPES,
  TAG,
  TAG_TONES,
};
