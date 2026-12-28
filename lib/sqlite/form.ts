import type { OutputName } from "@handijitcom/doc-template/sqlite";
import {
  formatMoney,
  formatPct,
  formatPrice,
  formatQuantity,
} from "@handijitcom/app-kit";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import { COMMERCIAL_DOCUMENT_TEXTS } from "@handijitcom/domain-commercial-document";
import {
  FORM_PAPERS,
  FORM_PARTS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type {
  BookkeepingProgramDefinition,
  FormPaper,
  FormPart,
  InvoiceForm,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { lineAmount, unitPrice } from "@handijitcom/decimal";
import type { Price4 } from "@handijitcom/decimal";
import { calibrationTemplate, renderFormPage } from "@handijitcom/print";
import type { LabelTemplate, TextItem } from "@handijitcom/print";
import { liraInWords } from "@handijitcom/tr";

import { refuse } from "./kit";

type Place = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly right?: boolean;
  readonly lines?: number;
};

/** Where a common form keeps each value, in millimetres, before the company's own shifts. */
const PLACES: Readonly<
  Record<
    FormPaper,
    Readonly<Record<Exclude<FormPart, "lines">, Place>> & {
      readonly lines: { readonly y: number; readonly step: number };
      readonly columns: Readonly<Record<string, Place>>;
      readonly points: number;
    }
  >
> = {
  A4: {
    party: { x: 15, y: 50, width: 100 },
    tax: { x: 15, y: 72, width: 100 },
    date: { x: 150, y: 50, width: 45 },
    lines: { y: 95, step: 7 },
    words: { x: 15, y: 235, width: 105, lines: 2 },
    totals: { x: 145, y: 235, width: 50, right: true },
    columns: {
      name: { x: 15, y: 0, width: 88 },
      quantity: { x: 104, y: 0, width: 24, right: true },
      price: { x: 129, y: 0, width: 26, right: true },
      vat: { x: 156, y: 0, width: 12, right: true },
      amount: { x: 169, y: 0, width: 26, right: true },
    },
    points: 10,
  },
  A5: {
    party: { x: 10, y: 35, width: 70 },
    tax: { x: 10, y: 52, width: 70 },
    date: { x: 105, y: 35, width: 33 },
    lines: { y: 68, step: 7 },
    words: { x: 10, y: 165, width: 70, lines: 2 },
    totals: { x: 98, y: 165, width: 40, right: true },
    columns: {
      name: { x: 10, y: 0, width: 55 },
      quantity: { x: 66, y: 0, width: 18, right: true },
      price: { x: 85, y: 0, width: 19, right: true },
      vat: { x: 105, y: 0, width: 10, right: true },
      amount: { x: 116, y: 0, width: 22, right: true },
    },
    points: 8,
  },
};
const SIZES = {
  A4: { widthMm: 210, heightMm: 297 },
  A5: { widthMm: 148, heightMm: 210 },
} as const;
const ROW_MM = 5;

/** The form's template with every value at its place, moved by the part's own shift. */
const templateOf = (
  { paper, parts }: InvoiceForm,
  rows: number,
  totals: number
): LabelTemplate => {
  const { columns, lines, points, ...places } = PLACES[paper];
  const item = (
    id: string,
    part: FormPart,
    { lines: many = 1, right = false, width, x, y }: Place
  ): TextItem => ({
    id,
    type: "text",
    x: x + (parts[part]?.xMm ?? 0),
    y: y + (parts[part]?.yMm ?? 0),
    width,
    height: ROW_MM * many,
    text: `{${id}}`,
    fontSize: points,
    bold: false,
    align: right ? "right" : "left",
    maxLines: many,
  });
  return {
    ...SIZES[paper],
    items: [
      ...(["party", "tax", "date", "words"] as const).map((part) =>
        item(part, part, places[part])
      ),
      item("address", "party", {
        ...places.party,
        y: places.party.y + ROW_MM,
        lines: 2,
      }),
      ...Array.from({ length: totals }, (_, at) =>
        item(`totals${String(at)}`, "totals", {
          ...places.totals,
          y: places.totals.y + at * ROW_MM,
        })
      ),
      ...Array.from({ length: rows }, (_, at) =>
        Object.entries(columns).map(([column, place]) =>
          item(`${column}${String(at)}`, "lines", {
            ...place,
            y: lines.y + at * lines.step,
          })
        )
      ).flat(),
    ],
  };
};

type Drawn = {
  readonly title: string;
  readonly fileName?: OutputName;
  readonly html: string;
  readonly widthMm: number;
  readonly heightMm: number;
};

/**
 * The price that makes the line's amount with its quantity: the form has no place for a discount, and
 * its amount is without VAT also where the document's prices include it.
 */
const priceOf = ({
  baseAmount,
  quantity,
  unitPrice: price,
}: CommercialDocument["lines"][number]): Price4 =>
  lineAmount(quantity, price) === baseAmount
    ? price
    : unitPrice(baseAmount, quantity);

/** An invoice's values on the company's own pre-printed form, and nothing but them. */
const drawForm = (
  form: InvoiceForm,
  document: CommercialDocument,
  css: string
): Drawn => {
  const { currency, lines, otherTaxes, party, totals } = document;
  const { rows: limit } = FORM_PAPERS.find(
    ({ value }) => value === form.paper
  ) as (typeof FORM_PAPERS)[number];
  if (lines.length > limit)
    refuse(
      "BLOCKED",
      `${form.paper} matbu forma en çok ${String(limit)} satır sığar; bu belgede ${String(lines.length)} satır var.`
    );
  const money = (amount: number): string =>
    formatMoney(amount as never, currency);
  const sums = [
    totals.subtotal,
    totals.vatTotal,
    ...(totals.withholdingTotal === 0 ? [] : [-totals.withholdingTotal]),
    ...otherTaxes.map(({ amount }) => amount),
    totals.payable,
  ];
  const { units } = COMMERCIAL_DOCUMENT_TEXTS.print;
  const page = renderFormPage(
    templateOf(form, lines.length, sums.length),
    {
      party: party?.name ?? "",
      address: [party?.address, party?.district, party?.city]
        .filter(Boolean)
        .join(", "),
      tax: [party?.taxOffice, party?.taxNumber].filter(Boolean).join(" · "),
      date: document.date.split("-").reverse().join("."),
      words: currency === "TRY" ? liraInWords(totals.payable) : "",
      ...Object.fromEntries(
        sums.map((amount, at) => [`totals${String(at)}`, money(amount)])
      ),
      ...Object.fromEntries(
        lines.flatMap((line, at) => [
          [`name${String(at)}`, line.description],
          [
            `quantity${String(at)}`,
            `${formatQuantity(line.quantity, 4)} ${units[line.unitCode ?? ""] ?? ""}`.trim(),
          ],
          [`price${String(at)}`, formatPrice(priceOf(line))],
          [`vat${String(at)}`, formatPct(line.vatRate)],
          [`amount${String(at)}`, money(line.baseAmount)],
        ])
      ),
    },
    { css, offsets: form.page }
  );
  return {
    title: `Matbu fatura · ${document.number ?? "Taslak"}`,
    fileName: {
      of: document.party?.name ?? null,
      document: "Matbu fatura",
      detail: document.number ?? "Taslak",
    },
    html: page.html,
    widthMm: page.widthMm,
    heightMm: page.heightMm,
  };
};

/** The form's own names in frames, printed on it to see where the printer puts them. */
const drawCalibration = (
  form: InvoiceForm,
  css: string,
  say: BookkeepingProgramDefinition["say"]
): Drawn => {
  const template = templateOf(form, 1, 1);
  const named = calibrationTemplate(template, form.page).template;
  const labels = new Map<string, string>([
    ...FORM_PARTS.map(({ id, label }) => [id, say(label)] as const),
    ["address", say("Cari adresi")],
    ["totals0", "Toplamlar"],
    ["name0", "Satırlar"],
    ["quantity0", "Miktar"],
    ["price0", "Fiyat"],
    ["vat0", "KDV"],
    ["amount0", "Tutar"],
  ]);
  const page = renderFormPage(
    {
      ...named,
      items: named.items.map((item) =>
        item.type === "text"
          ? { ...item, text: labels.get(item.id) ?? item.text }
          : item
      ),
    },
    {},
    { css }
  );
  return {
    title: "Matbu form hizalama sayfası",
    html: page.html,
    widthMm: page.widthMm,
    heightMm: page.heightMm,
  };
};

export type { Drawn };
export { drawCalibration, drawForm };
