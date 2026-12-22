import type { FormShift } from "./form";

/** What is written on a bank's leaf, each part moved on its own (Ayarlar › Cihazlar). */
const CHEQUE_PARTS = Object.freeze([
  { id: "date", label: "Tarih" },
  { id: "place", label: "Yer" },
  { id: "payee", label: "Lehtar" },
  { id: "amount", label: "Tutar" },
  { id: "words", label: "Yazıyla tutar" },
] as const);

type ChequePart = (typeof CHEQUE_PARTS)[number]["id"];

/** The bank's cheque leaf: its size and where the printer puts things on it. */
type ChequeForm = {
  readonly widthMm: number;
  readonly heightMm: number;
  /** The whole leaf's shift. */
  readonly page: FormShift;
  readonly parts: Readonly<Partial<Record<ChequePart, FormShift>>>;
};

/** The smallest and the largest leaf, in millimetres. */
const CHEQUE_SIZE_MM = Object.freeze({ min: 60, max: 297 });

/** The size a leaf starts from; banks differ, so it is measured and corrected in Cihazlar. */
const FIRST_CHEQUE_FORM: ChequeForm = Object.freeze({
  widthMm: 170,
  heightMm: 80,
  page: { xMm: 0, yMm: 0 },
  parts: {},
});

export type { ChequeForm, ChequePart };
export { CHEQUE_PARTS, CHEQUE_SIZE_MM, FIRST_CHEQUE_FORM };
