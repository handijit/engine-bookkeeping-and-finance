import { DISPATCH_TYPES } from "./records/billing";

/** The outputs of the engine by the code a page asks for them with. */
const OUTPUT = Object.freeze({
  statement: "account-statement",
  letter: "reconciliation-letter",
  lateness: "lateness-letter",
  accountCard: "account-card",
  cashClose: "cash-close",
  invoice: "invoice",
  despatch: "despatch",
  offer: "proforma",
  receipt: "receipt",
  cheque: "cheque-print",
  note: "promissory-note",
  bordro: "bordro",
  accounting: "accounting-export",
} as const);

/** What a commercial document of a type is printed as. */
const outputOfDocument = (type: string): string =>
  DISPATCH_TYPES.includes(type)
    ? OUTPUT.despatch
    : type === "proforma"
      ? OUTPUT.offer
      : OUTPUT.invoice;

/** Each output's name, on screen and as a file. */
const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  [OUTPUT.statement]: "Hesap dökümü",
  [OUTPUT.letter]: "Mutabakat mektubu",
  [OUTPUT.lateness]: "Gecikme mektubu",
  [OUTPUT.accountCard]: "Cari bilgileri",
  [OUTPUT.cashClose]: "Gün sonu tutanağı",
  [OUTPUT.invoice]: "Fatura",
  [OUTPUT.despatch]: "Sevk fişi",
  [OUTPUT.offer]: "Proforma fatura",
  [OUTPUT.receipt]: "Makbuz",
  [OUTPUT.cheque]: "Çek yaprağı",
  [OUTPUT.note]: "Senet",
  [OUTPUT.bordro]: "Çek ve senet bordrosu",
  [OUTPUT.accounting]: "Muhasebe aktarımı",
});

/** The invoice's layout that prints only its values, on the company's own form. */
const FORM_LAYOUT = "form";
/** The record asked for when the form itself is tried: no invoice, the names in frames. */
const FORM_TRIAL = "hizalama";

export { FORM_LAYOUT, FORM_TRIAL, OUTPUT, OUTPUT_NAMES, outputOfDocument };
