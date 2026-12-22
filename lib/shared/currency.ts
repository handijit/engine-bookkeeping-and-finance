import { currencyLabelOf } from "@handijitcom/tr-codes";

/** The currencies a cari, a till or a bank account is kept in. */
const ACCOUNT_CURRENCIES = Object.freeze(["TRY", "USD", "EUR", "GBP"] as const);

/** The same as a choice, written as people read them: "TL", never its code. */
const CURRENCY_OPTIONS = Object.freeze(
  ACCOUNT_CURRENCIES.map((value) => ({ value, label: currencyLabelOf(value) }))
);

/** What a record is kept in, to read only. */
const CURRENCY_FIELD = {
  kind: "choice",
  label: "Para birimi",
  options: CURRENCY_OPTIONS,
  readOnly: true,
} as const;

/** The money of a record that has a currency of its own is said in it. */
const OWN_CURRENCY = { field: "currency" } as const;

export { ACCOUNT_CURRENCIES, CURRENCY_FIELD, CURRENCY_OPTIONS, OWN_CURRENCY };
