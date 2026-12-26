import { useSettingsForm } from "@handijitcom/app-kit/program-react";
import {
  SettingsGroup,
  SettingsRow,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { ITEM_LABEL_SIZES } from "@handijitcom/domain-stock";
import {
  CHEQUE_PARTS,
  CHEQUE_SIZE_MM,
  FORM_LAYOUT,
  FORM_PAPERS,
  FORM_PARTS,
  FORM_SHIFT_LIMIT_MM,
  FORM_TRIAL,
  OUTPUT,
  SETTING,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type {
  ChequeForm,
  FormPaper,
  FormShift,
  InvoiceForm,
} from "@handijitcom/engine-bookkeeping-and-finance";
import {
  Field,
  FormGrid,
  FormGridItem,
  Input,
  SegmentedControl,
  Select,
  UIVariant,
} from "@handijitcom/ui";
import type { FC } from "react";

import { useBooks } from "../kit";
import type { Saved } from "./rules";

// Ayarlar > Cihazlar: what the printer prints on, and how it is lined up.

/** The paper of the receipts and the day end's report: a page, or a receipt printer's roll. */
const useReceiptSettings = (): Saved => {
  const { form, setForm, isDirty, isSaving, save } = useSettingsForm<boolean>({
    keys: [SETTING.receiptRoll],
    read: (values) => values[SETTING.receiptRoll] === true,
    write: (isRoll) => ({ [SETTING.receiptRoll]: isRoll }),
  });
  return {
    isDirty,
    isSaving,
    onSave: save,
    content: (
      <SettingsRow
        label="Kâğıt"
        hint="Fiş yazıcınız varsa 80 mm’yi seçin; makbuz ve gün sonu tutanağı fişe basılır."
      >
        <SegmentedControl<"page" | "roll">
          label="Makbuz ve gün sonu kâğıdı"
          options={[
            { value: "page", label: "A5 ve A4 sayfa" },
            { value: "roll", label: "80 mm fiş" },
          ]}
          value={form === true ? "roll" : "page"}
          onChange={(paper) => setForm(paper === "roll")}
        />
      </SettingsRow>
    ),
  };
};

/** The size a product's barcode label is made in. */
const useLabelSettings = (): Saved => {
  const { form, setForm, isDirty, isSaving, save } = useSettingsForm<string>({
    keys: [SETTING.labelSize],
    read: (values) =>
      (values[SETTING.labelSize] ??
        SETTING_DEFAULTS[SETTING.labelSize]) as string,
    write: (size) => ({ [SETTING.labelSize]: size }),
  });
  return {
    isDirty,
    isSaving,
    onSave: save,
    content: (
      <FormGrid>
        <FormGridItem span={6}>
          <Field label="Etiket ölçüsü">
            {(field) => (
              <Select
                {...field}
                label="Etiket ölçüsü"
                value={form ?? ""}
                onChange={setForm}
                options={ITEM_LABEL_SIZES.map((size) => ({
                  value: size,
                  label: `${size.replace("x", " × ")} mm`,
                }))}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    ),
  };
};

/** The shifts of a ready paper as they are typed ("1,5"), by the part; `page` moves everything. */
type Shifts = Readonly<
  Record<string, { readonly x: string; readonly y: string }>
>;
type Part = { readonly id: string; readonly label: string };
type Placed = {
  readonly page: FormShift;
  readonly parts: Readonly<Partial<Record<string, FormShift>>>;
};
type FormFields = { readonly paper: FormPaper; readonly shifts: Shifts };
const PAGE_PART = "page";
/** Millimetres as they are typed; NaN for what is no number. */
const mmOf = (text: string): number =>
  text.trim() === "" ? 0 : Number(text.trim().replace(",", "."));
const mmText = (value: number): string =>
  value === 0 ? "" : String(value).replace(".", ",");

const shiftsOf = (known: readonly Part[], { page, parts }: Placed): Shifts =>
  Object.fromEntries(
    [{ id: PAGE_PART }, ...known].map(({ id }) => {
      const shift = id === PAGE_PART ? page : parts[id];
      return [id, { x: mmText(shift?.xMm ?? 0), y: mmText(shift?.yMm ?? 0) }];
    })
  );
const placedOf = (known: readonly Part[], shifts: Shifts): Placed => {
  const shiftOf = (id: string): FormShift => ({
    xMm: mmOf(shifts[id]?.x ?? ""),
    yMm: mmOf(shifts[id]?.y ?? ""),
  });
  return {
    page: shiftOf(PAGE_PART),
    parts: Object.fromEntries(known.map(({ id }) => [id, shiftOf(id)])),
  };
};
const shiftErrors = (shifts: Shifts): Record<string, string> =>
  Object.fromEntries(
    Object.entries(shifts).flatMap(([id, shift]) =>
      (["x", "y"] as const).flatMap((axis) =>
        Math.abs(mmOf(shift[axis])) <= FORM_SHIFT_LIMIT_MM
          ? []
          : [
              [
                `${id}.${axis}`,
                `-${String(FORM_SHIFT_LIMIT_MM)} ile ${String(FORM_SHIFT_LIMIT_MM)} arasında yazın.`,
              ],
            ]
      )
    )
  );

type MmFieldProps = {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly error: string | undefined;
};
const MmField: FC<MmFieldProps> = ({ label, value, onChange, error }) => (
  <FormGridItem span={6}>
    <Field label={`${label} (mm)`} {...(error === undefined ? {} : { error })}>
      {(field) => (
        <Input
          {...field}
          inputMode="decimal"
          placeholder="0"
          maxLength={6}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  </FormGridItem>
);

type ShiftFieldsProps = {
  readonly whole: string;
  readonly parts: readonly Part[];
  readonly shifts: Shifts | undefined;
  readonly errors: Readonly<Record<string, string | undefined>>;
  readonly onChange: (shifts: Shifts) => void;
};
/** How far each part is moved, right and down. */
const ShiftFields: FC<ShiftFieldsProps> = ({
  whole,
  parts,
  shifts = {},
  errors,
  onChange,
}) => {
  const { say } = useBooks();
  return [{ id: PAGE_PART, label: whole }, ...parts].flatMap(({ id, label }) =>
    (["x", "y"] as const).map((axis) => (
      <MmField
        key={`${id}.${axis}`}
        label={`${say(label)}: ${axis === "x" ? "sağa" : "aşağı"}`}
        error={errors[`${id}.${axis}`]}
        value={shifts[id]?.[axis] ?? ""}
        onChange={(text) =>
          onChange({
            ...shifts,
            [id]: { ...(shifts[id] ?? { x: "", y: "" }), [axis]: text },
          })
        }
      />
    ))
  );
};

/** The pre-printed invoice form's paper and what is moved on it. */
const useInvoiceFormSettings = (): Saved => {
  const { print } = useBooks();
  const { form, setForm, errors, isDirty, isSaving, save } =
    useSettingsForm<FormFields>({
      keys: [SETTING.invoiceForm],
      read: (values) => {
        const saved = (values[SETTING.invoiceForm] ??
          SETTING_DEFAULTS[SETTING.invoiceForm]) as InvoiceForm;
        return { paper: saved.paper, shifts: shiftsOf(FORM_PARTS, saved) };
      },
      write: ({ paper, shifts }) => ({
        [SETTING.invoiceForm]: { paper, ...placedOf(FORM_PARTS, shifts) },
      }),
      check: ({ shifts }) => shiftErrors(shifts),
    });
  return {
    isDirty,
    isSaving,
    onSave: save,
    content: (
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Form boyu">
            {(field) => (
              <Select
                {...field}
                label="Form boyu"
                value={form?.paper ?? "A4"}
                onChange={(paper) => {
                  if (form !== null) setForm({ ...form, paper });
                }}
                options={FORM_PAPERS.map(({ label, value }) => ({
                  value,
                  label,
                }))}
              />
            )}
          </Field>
        </FormGridItem>
        <ShiftFields
          whole="Bütün sayfa"
          parts={FORM_PARTS}
          shifts={form?.shifts}
          errors={errors}
          onChange={(shifts) => {
            if (form !== null) setForm({ ...form, shifts });
          }}
        />
        <FormGridItem span={12}>
          <WriteButton
            isWrite={false}
            type="button"
            variant={UIVariant.SECONDARY}
            disabled={isDirty}
            onClick={() =>
              print({
                output: OUTPUT.invoice,
                record: FORM_TRIAL,
                layout: FORM_LAYOUT,
              })
            }
          >
            Deneme sayfası yazdır
          </WriteButton>
        </FormGridItem>
      </FormGrid>
    ),
  };
};

type LeafFields = {
  readonly width: string;
  readonly height: string;
  readonly shifts: Shifts;
};
const SIDES = [
  { id: "width", label: "Yaprağın eni" },
  { id: "height", label: "Yaprağın boyu" },
] as const;

/** The bank's cheque leaf: its measured size and what is moved on it. */
const useChequeFormSettings = (): Saved => {
  const { print } = useBooks();
  const { form, setForm, errors, isDirty, isSaving, save } =
    useSettingsForm<LeafFields>({
      keys: [SETTING.chequeForm],
      read: (values) => {
        const saved = (values[SETTING.chequeForm] ??
          SETTING_DEFAULTS[SETTING.chequeForm]) as ChequeForm;
        return {
          width: mmText(saved.widthMm),
          height: mmText(saved.heightMm),
          shifts: shiftsOf(CHEQUE_PARTS, saved),
        };
      },
      write: ({ height, shifts, width }) => ({
        [SETTING.chequeForm]: {
          widthMm: mmOf(width),
          heightMm: mmOf(height),
          ...placedOf(CHEQUE_PARTS, shifts),
        },
      }),
      check: (typed) => {
        const { max, min } = CHEQUE_SIZE_MM;
        return {
          ...shiftErrors(typed.shifts),
          ...Object.fromEntries(
            SIDES.flatMap(({ id }) => {
              const side = mmOf(typed[id]);
              return side >= min && side <= max
                ? []
                : [[id, `${String(min)} ile ${String(max)} arasında yazın.`]];
            })
          ),
        };
      },
    });
  return {
    isDirty,
    isSaving,
    onSave: save,
    content: (
      <FormGrid>
        {SIDES.map(({ id, label }) => (
          <MmField
            key={id}
            label={label}
            error={errors[id]}
            value={form?.[id] ?? ""}
            onChange={(text) => {
              if (form !== null) setForm({ ...form, [id]: text });
            }}
          />
        ))}
        <ShiftFields
          whole="Bütün yaprak"
          parts={CHEQUE_PARTS}
          shifts={form?.shifts}
          errors={errors}
          onChange={(shifts) => {
            if (form !== null) setForm({ ...form, shifts });
          }}
        />
        <FormGridItem span={12}>
          <WriteButton
            isWrite={false}
            type="button"
            variant={UIVariant.SECONDARY}
            disabled={isDirty}
            onClick={() => print({ output: OUTPUT.cheque, record: FORM_TRIAL })}
          >
            Çek yaprağı denemesi yazdır
          </WriteButton>
        </FormGridItem>
      </FormGrid>
    ),
  };
};

/** What is printed on ready paper, saved together: each part only when the program has it. */
const useDeviceSettings = (): Saved => {
  const { has } = useBooks();
  const form = useInvoiceFormSettings();
  const leaf = useChequeFormSettings();
  const label = useLabelSettings();
  const receipt = useReceiptSettings();
  const parts = [
    ...(has("treasury")
      ? [{ id: "receipt", title: "Makbuz ve gün sonu", ...receipt }]
      : []),
    ...(has("billing")
      ? [{ id: "form", title: "Matbu fatura formu", ...form }]
      : []),
    ...(has("cheques") ? [{ id: "leaf", title: "Çek yaprağı", ...leaf }] : []),
    ...(has("catalog")
      ? [{ id: "label", title: "Barkod etiketi", ...label }]
      : []),
  ];
  return {
    isDirty: parts.some(({ isDirty }) => isDirty),
    isSaving: parts.some(({ isSaving }) => isSaving),
    onSave: async () => {
      for (const { isDirty, onSave } of parts) if (isDirty) await onSave();
    },
    content: (
      <>
        {parts.map(({ content, id, title }) => (
          <SettingsGroup key={id} title={title}>
            {id === "receipt" ? (
              content
            ) : (
              <div className="hd-settings-block">{content}</div>
            )}
          </SettingsGroup>
        ))}
      </>
    ),
  };
};

export { useDeviceSettings };
