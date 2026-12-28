import type { Cheque } from "@handijitcom/domain-treasury";
import { CHEQUE_PARTS } from "@handijitcom/engine-bookkeeping-and-finance";
import type {
  ChequeForm,
  ChequePart,
} from "@handijitcom/engine-bookkeeping-and-finance";
import {
  calibrationTemplate,
  chequeFields,
  renderFormPage,
} from "@handijitcom/print";
import type { LabelTemplate } from "@handijitcom/print";
import { liraInWords } from "@handijitcom/tr";

import type { Drawn } from "./form";
import { refuse } from "./kit";

/** Where a leaf keeps each value, as parts of its width and height, before the user's shifts. */
const PLACES: Readonly<
  Record<
    ChequePart,
    {
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly text: string;
      readonly lines?: number;
      readonly right?: boolean;
    }
  >
> = {
  place: { x: 0.52, y: 0.1, width: 0.2, text: "{place}" },
  date: { x: 0.74, y: 0.1, width: 0.22, text: "{date}", right: true },
  payee: { x: 0.08, y: 0.3, width: 0.55, text: "{payee}" },
  amount: {
    x: 0.66,
    y: 0.3,
    width: 0.3,
    text: "{amount} {currency}",
    right: true,
  },
  words: { x: 0.08, y: 0.44, width: 0.88, text: "{amountInWords}", lines: 2 },
};
const LINE_MM = 6;

const templateOf = ({
  heightMm,
  parts,
  widthMm,
}: ChequeForm): LabelTemplate => ({
  widthMm,
  heightMm,
  items: CHEQUE_PARTS.map(({ id }) => {
    const { lines = 1, right = false, text, width, x, y } = PLACES[id];
    return {
      id,
      type: "text",
      x: x * widthMm + (parts[id]?.xMm ?? 0),
      y: y * heightMm + (parts[id]?.yMm ?? 0),
      width: width * widthMm,
      height: LINE_MM * lines,
      text,
      fontSize: 10,
      bold: false,
      align: right ? "right" : "left",
      maxLines: lines,
    };
  }),
});

/** A cheque the company gives, written on its bank's own leaf. */
const drawLeaf = (
  form: ChequeForm,
  {
    amount,
    currency,
    direction,
    dueDate,
    issuePlace,
    kind,
    partyName,
    serialNo,
  }: Cheque,
  { css, place }: { readonly css: string; readonly place: string }
): Drawn => {
  if (kind !== "cheque" || direction !== "issued")
    refuse("BLOCKED", "Yalnız sizin verdiğiniz çek yaprağa yazılır.");
  if (currency !== "TRY")
    refuse("BLOCKED", "Çek yaprağına yalnız lira tutar yazıyla basılır.");
  const page = renderFormPage(
    templateOf(form),
    chequeFields(
      {
        amount,
        currency,
        // The day on the leaf is the day it is paid on.
        date: dueDate,
        place: issuePlace ?? place,
        payee: partyName as string,
      },
      { amountToWords: (value) => liraInWords(value) }
    ),
    { css, offsets: form.page }
  );
  return {
    title: `Çek yaprağı · ${serialNo}`,
    fileName: { of: partyName, document: "Çek yaprağı", detail: serialNo },
    html: page.html,
    widthMm: page.widthMm,
    heightMm: page.heightMm,
  };
};

/** The leaf's own names in frames, printed on a plain paper and held over a leaf. */
const drawLeafTrial = (form: ChequeForm, css: string): Drawn => {
  const named = calibrationTemplate(templateOf(form), form.page).template;
  const labels = new Map<string, string>(
    CHEQUE_PARTS.map(({ id, label }) => [id, label])
  );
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
    title: "Çek yaprağı hizalama sayfası",
    html: page.html,
    widthMm: page.widthMm,
    heightMm: page.heightMm,
  };
};

export { drawLeaf, drawLeafTrial };
