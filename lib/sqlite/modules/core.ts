import { documentChoiceOps } from "@handijitcom/doc-template/sqlite";
import {
  operation,
  operationTable,
  settingsOps,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { ITEM_LABEL_SIZES } from "@handijitcom/domain-stock";
import {
  CHEQUE_PARTS,
  CHEQUE_SIZE_MM,
  FORM_PARTS,
  FORM_SHIFT_LIMIT_MM,
  OUTPUT,
  SETTING,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type {
  ChequePart,
  FormPart,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { z } from "zod";

import { IN, refuse } from "../kit";
import type { BookkeepingWorld } from "../world";

/** A message text of Ayarlar › Mesaj metinleri: never empty. */
const messageText = z
  .string()
  .trim()
  .min(1, "Mesaj metni boş kalmaz.")
  .max(4000);

const LIMITS_MESSAGE = "Gün sınırları küçükten büyüğe, en çok beş tane.";

const FAR_MESSAGE = `En çok ${String(FORM_SHIFT_LIMIT_MM)} mm kaydırılır.`;
const mm = z
  .number()
  .min(-FORM_SHIFT_LIMIT_MM, FAR_MESSAGE)
  .max(FORM_SHIFT_LIMIT_MM, FAR_MESSAGE);
const shift = z.object({ xMm: mm, yMm: mm });
const SIZE_MESSAGE = `${String(CHEQUE_SIZE_MM.min)} ile ${String(CHEQUE_SIZE_MM.max)} mm arasında bir ölçü yazın.`;
const side = z
  .number()
  .min(CHEQUE_SIZE_MM.min, SIZE_MESSAGE)
  .max(CHEQUE_SIZE_MM.max, SIZE_MESSAGE);

const RULES: Readonly<Record<string, z.ZodType>> = {
  [SETTING.agingLimits]: z
    .array(z.number().int().min(1).max(3_650))
    .min(1, LIMITS_MESSAGE)
    .max(5, LIMITS_MESSAGE)
    .refine(
      (limits) =>
        limits.every((limit, at) => at === 0 || limit > Number(limits[at - 1])),
      LIMITS_MESSAGE
    ),
  [SETTING.labelSize]: z.enum(ITEM_LABEL_SIZES),
  [SETTING.receiptRoll]: z.boolean(),
  [SETTING.invoiceForm]: z.object({
    paper: z.enum(["A4", "A5"]),
    page: shift,
    parts: z.partialRecord(
      z.enum(FORM_PARTS.map(({ id }) => id) as [FormPart, ...FormPart[]]),
      shift
    ),
  }),
  [SETTING.chequeForm]: z.object({
    widthMm: side,
    heightMm: side,
    page: shift,
    parts: z.partialRecord(
      z.enum(CHEQUE_PARTS.map(({ id }) => id) as [ChequePart, ...ChequePart[]]),
      shift
    ),
  }),
};

/** The rule of a setting's value, by its key; a setting without one keeps any JSON value. */
const schemaOf = (key: string): z.ZodType | undefined =>
  key.startsWith("messaging.text.") ? messageText : RULES[key];

/** What prints on a receipt printer's roll too, and the layout it has there. */
const ROLLED: readonly string[] = [OUTPUT.receipt, OUTPUT.cashClose];
const ROLL_LAYOUT = "receipt-80";

type OutputItem = z.infer<typeof outputItem>;
const outputItem = z.object({
  output: z.string(),
  record: z.string(),
  layout: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

const outputItems = z.object({ items: z.array(outputItem).min(1) });

/** `core`: the settings, the program's words and the outputs main asks for. */
const coreModule = ({
  operations,
  outputs,
  program,
  read,
  settings,
  undo,
}: BookkeepingWorld): OperationTable => {
  const choices = documentChoiceOps(outputs);
  /** The paper the company chose for its receipts, where the page asks for none. */
  const onItsPaper = (item: OutputItem): OutputItem =>
    item.layout === undefined &&
    ROLLED.includes(item.output) &&
    settings.read(SETTING.receiptRoll) === true
      ? { ...item, layout: ROLL_LAYOUT }
      : item;
  return {
    ...settingsOps(operations, {
      settings,
      schemaOf,
      terms: program.terms,
      // The IBAN written on a bank account is offered to the papers, not asked for again.
      bankAccounts: () =>
        read.all<{ bank: string; iban: string }>(
          `SELECT COALESCE(NULLIF(bank_name, ''), name) AS bank, iban FROM treasury_account
            WHERE kind = 'bank' AND is_active = 1 AND deleted_at IS NULL AND iban <> '' ORDER BY name`
        ),
    }),
    ...operationTable(operations, "core", {
      "core.undo.peek": operation({
        input: IN.noInput,
        run: () => {
          const step = undo.peek();
          return step === null ? null : { label: step.label };
        },
      }),
      "core.undo": operation({
        input: IN.noInput,
        write: true,
        run: () => {
          const step = undo.undo();
          return step === null
            ? refuse("NOT_FOUND", "Geri alınacak bir işlem yok.")
            : { label: step.label };
        },
      }),
      // app-kit's `DOCUMENT_CHOICE_CHANNELS`: Ayarlar › Belge seçenekleri asks by these names.
      "core.document.choices": operation({
        input: z.unknown(),
        run: choices.get,
      }),
      "core.document.choices.save": operation({
        input: z.unknown(),
        undo: "Belge seçenekleri",
        run: choices.save,
      }),
      // A look keeps nothing; `outputs.keep` keeps what was printed or saved as a PDF, where the
      // operation that issued it did not already.
      "outputs.render": operation({
        input: outputItem,
        run: (item) => outputs.render(onItsPaper(item), { keep: false }),
      }),
      "outputs.merge": operation({
        input: outputItems,
        run: ({ items }) =>
          outputs.merge(items.map(onItsPaper), { keep: false }),
      }),
      "outputs.keep": operation({
        input: outputItems,
        write: true,
        run: ({ items }) => {
          outputs.merge(items.map(onItsPaper));
        },
      }),
      "outputs.excel": operation({ input: outputItem, run: outputs.excel }),
    }),
  };
};

export { coreModule };
