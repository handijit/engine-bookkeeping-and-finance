/** The outputs of the engine by the code a page asks for them with. */
const OUTPUT = Object.freeze({
  statement: "account-statement",
  letter: "reconciliation-letter",
  accountCard: "account-card",
  cashClose: "cash-close",
} as const);

/** Each output's name, on screen and as a file. */
const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  [OUTPUT.statement]: "Hesap dökümü",
  [OUTPUT.letter]: "Mutabakat mektubu",
  [OUTPUT.accountCard]: "Cari bilgileri",
  [OUTPUT.cashClose]: "Gün sonu tutanağı",
});

export { OUTPUT, OUTPUT_NAMES };
