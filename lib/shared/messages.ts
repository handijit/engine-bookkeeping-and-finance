import type { JsonValue } from "@handijitcom/data";

import { FIRST_CHEQUE_FORM } from "./cheque-form";
import { FIRST_FORM } from "./form";

/** A ready text of Ayarlar › Mesaj metinleri, in app-kit's `MessageTextDefinition` shape. */
type MessageText = {
  readonly kind: string;
  readonly label: string;
  readonly setting: string;
  readonly marks: readonly string[];
};

/**
 * The program's ready texts (ORTAK section 13: the program sends nothing, the user presses Send
 * in WhatsApp). Every text also has {müşteri}, {firma} and {telefon}.
 */
const MESSAGE_TEXTS: readonly MessageText[] = Object.freeze([]);

/** The settings of the engine by what they decide. */
const SETTING = Object.freeze({
  /** The upper day limits of the aging columns, ascending. */
  agingLimits: "party.agingLimits",
  /** The size of a product's barcode label (`ITEM_LABEL_SIZES`). */
  labelSize: "catalog.labelSize",
  /** Whether receipts and the day end's report print on the roll of a receipt printer. */
  receiptRoll: "treasury.receiptRoll",
  /** The pre-printed invoice form (`InvoiceForm`). */
  invoiceForm: "billing.invoiceForm",
  /** The bank's cheque leaf (`ChequeForm`). */
  chequeForm: "cheques.chequeForm",
} as const);

/** Every setting's value until the user changes it. */
const SETTING_DEFAULTS: Readonly<Record<string, JsonValue>> = Object.freeze({
  [SETTING.agingLimits]: [30, 60, 90],
  [SETTING.labelSize]: "40x30",
  [SETTING.receiptRoll]: false,
  [SETTING.invoiceForm]: FIRST_FORM,
  [SETTING.chequeForm]: FIRST_CHEQUE_FORM,
});

export type { MessageText };
export { MESSAGE_TEXTS, SETTING, SETTING_DEFAULTS };
