import { DOCUMENT_TYPES } from "./records/billing";
import { ACCOUNT_KINDS } from "./records/party";

/** What an accounting code is given to. */
type CodeSourceType =
  | "party_kind"
  | "treasury_account"
  | "category"
  | "document_type"
  | "product_group"
  | "vat_rate"
  | "withholding"
  | "other";
type CodeSide = "debit" | "credit" | "both";

/** A thing the export writes a line for, by which its code is looked up. */
type CodeSource = {
  readonly type: CodeSourceType;
  readonly code: string;
  readonly side: CodeSide;
};

/** The headings the codes stand under, in the order the accountant's page shows them. */
const CODE_GROUPS: Readonly<Record<CodeSourceType, string>> = Object.freeze({
  party_kind: "Cariler",
  treasury_account: "Kasa, banka ve kartlar",
  category: "Gelir ve gider türleri",
  document_type: "Satış ve alışlar",
  product_group: "Ürün grupları (isteğe bağlı)",
  vat_rate: "KDV",
  withholding: "Tevkifat ve stopaj",
  other: "Öteki kodlar",
});

/** The documents that write a cari's account. */
const BOOKED_TYPES: readonly string[] = Object.freeze([
  "sales_invoice",
  "freelance_receipt",
  "sales_return",
  "purchase_invoice",
  "expense_voucher",
  "purchase_return",
]);

const OTHER_SOURCES = Object.freeze([
  { value: "cheque_received", label: "Alınan çekler" },
  { value: "note_received", label: "Alınan senetler" },
  { value: "cheque_issued", label: "Verilen çekler" },
  { value: "note_issued", label: "Verilen senetler" },
  { value: "discount_given", label: "Müşteriye erken ödeme iskontosu" },
  { value: "bank_charge", label: "Banka masrafı" },
  { value: "count_short", label: "Kasa sayım noksanı" },
  { value: "count_over", label: "Kasa sayım fazlası" },
  { value: "fx_gain", label: "Kur kazancı" },
  { value: "fx_loss", label: "Kur kaybı" },
  { value: "manual", label: "Elle yazılan cari ve kasa hareketleri" },
] as const);

/**
 * The code first offered for a source, by the uniform chart of accounts (annex of the
 * communiqué on accounting system applications no. 1). A source it has no plain answer for is
 * left to the accountant.
 */
const SUGGESTED_CODES: Readonly<Record<string, string>> = Object.freeze({
  "party_kind|customer": "120",
  "party_kind|both": "120",
  "party_kind|supplier": "320",
  "party_kind|employee": "335",
  "document_type|sales_invoice": "600",
  "document_type|freelance_receipt": "600",
  "document_type|sales_return": "610",
  "document_type|purchase_invoice": "153",
  "document_type|expense_voucher": "153",
  "document_type|purchase_return": "153",
  "vat_rate|debit": "191",
  "vat_rate|credit": "391",
  "withholding|vat": "360",
  "withholding|stopaj|debit": "193",
  "withholding|stopaj|credit": "360",
  "other|cheque_received": "101",
  "other|note_received": "121",
  "other|cheque_issued": "103",
  "other|note_issued": "321",
  "other|discount_given": "611",
  "other|count_short": "197",
  "other|count_over": "397",
  "other|fx_gain": "646",
  "other|fx_loss": "656",
  "treasury_account|cash": "100",
  "treasury_account|bank": "102",
  "treasury_account|pos": "108",
  "treasury_account|credit_card": "309",
  "treasury_account|loan": "300",
});

const CODED_KINDS: readonly {
  readonly value: string;
  readonly label: string;
}[] = ACCOUNT_KINDS;
const CODED_TYPES: readonly {
  readonly value: string;
  readonly label: string;
}[] = DOCUMENT_TYPES.filter(({ value }) => BOOKED_TYPES.includes(value));

export type { CodeSide, CodeSource, CodeSourceType };
export {
  BOOKED_TYPES,
  CODE_GROUPS,
  CODED_KINDS,
  CODED_TYPES,
  OTHER_SOURCES,
  SUGGESTED_CODES,
};
