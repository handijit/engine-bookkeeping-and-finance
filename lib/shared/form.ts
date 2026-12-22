/** The parts of a pre-printed invoice form, each moved on its own (Ayarlar › Matbu form). */
const FORM_PARTS = Object.freeze([
  { id: "party", label: "Cari adı ve adresi" },
  { id: "tax", label: "Vergi dairesi ve numarası" },
  { id: "date", label: "Fatura tarihi" },
  { id: "lines", label: "Satırlar" },
  { id: "words", label: "Yazıyla tutar" },
  { id: "totals", label: "Toplamlar" },
] as const);

type FormPart = (typeof FORM_PARTS)[number]["id"];
type FormPaper = "A4" | "A5";

/** How far a part is moved right and down, in millimetres; left and up are below zero. */
type FormShift = { readonly xMm: number; readonly yMm: number };

/** The company's form: its paper and where the printer puts things on it. */
type InvoiceForm = {
  readonly paper: FormPaper;
  /** The whole page's shift. */
  readonly page: FormShift;
  readonly parts: Readonly<Partial<Record<FormPart, FormShift>>>;
};

const FORM_PAPERS = Object.freeze([
  { value: "A4", label: "A4", rows: 18 },
  { value: "A5", label: "A5", rows: 10 },
] as const);

/** The furthest a part or the page is moved. */
const FORM_SHIFT_LIMIT_MM = 40;

const FIRST_FORM: InvoiceForm = Object.freeze({
  paper: "A4",
  page: { xMm: 0, yMm: 0 },
  parts: {},
});

export type { FormPaper, FormPart, FormShift, InvoiceForm };
export { FIRST_FORM, FORM_PAPERS, FORM_PARTS, FORM_SHIFT_LIMIT_MM };
