import {
  RecordListSettings,
  sayError,
  useLoad,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import {
  SettingsGroup,
  SettingsRow,
  WholeNumberInput,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import { ITEM_LABEL_SIZES } from "@handijitcom/domain-stock";
import {
  CATEGORY_KINDS,
  DOCUMENT_TYPES,
  FORM_LAYOUT,
  FORM_PAPERS,
  FORM_PARTS,
  FORM_SHIFT_LIMIT_MM,
  FORM_TRIAL,
  MOVEMENT_SIDES,
  OUTPUT,
  QUICK_TEXT_SCOPES,
  SETTING,
  SETTING_DEFAULTS,
  WAREHOUSE_KINDS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type {
  FormPaper,
  FormShift,
  InvoiceForm,
} from "@handijitcom/engine-bookkeeping-and-finance";
import {
  Button,
  DateField,
  Field,
  formatDate,
  FormGrid,
  FormGridItem,
  Input,
  Select,
  UIVariant,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC, ReactElement } from "react";

import { moneyText, useAct, useBooks, useRevision } from "../kit";

const labelOf = (
  options: readonly { readonly value: string; readonly label: string }[],
  value: unknown
): string => options.find((option) => option.value === value)?.label ?? "–";

type Saved = {
  readonly content: ReactElement;
  readonly onSave: () => Promise<void>;
  readonly isDirty: boolean;
  readonly isSaving: boolean;
};

const LIMITS = ["İlk sütun", "İkinci sütun", "Üçüncü sütun"] as const;

/** Ayarlar > Cari: the days the aging columns are split by. */
const useAgingSettings = (): Saved => {
  const { form, setForm, errors, isDirty, isSaving, save } = useSettingsForm<
    readonly string[]
  >({
    keys: [SETTING.agingLimits],
    read: (values) =>
      (
        (values[SETTING.agingLimits] ??
          SETTING_DEFAULTS[SETTING.agingLimits]) as number[]
      ).map(String),
    write: (limits) => ({ [SETTING.agingLimits]: limits.map(Number) }),
    check: (limits) => {
      const wrong: Record<string, string> = {};
      limits.forEach((limit, index) => {
        const before = index === 0 ? 0 : Number(limits[index - 1]);
        if (limit === "") wrong[String(index)] = "Gün sayısını yazın.";
        else if (Number(limit) <= before)
          wrong[String(index)] =
            index === 0
              ? "En az 1 gün yazın."
              : `${String(before)} günden büyük olmalı.`;
      });
      return wrong;
    },
  });
  const limits = form ?? [];
  return {
    isDirty,
    isSaving,
    onSave: save,
    content: (
      <FormGrid>
        {limits.map((limit, index) => (
          <FormGridItem key={LIMITS[index]} span={4}>
            <Field
              label={`${LIMITS[index] ?? ""} (gün)`}
              {...(errors[String(index)] === undefined
                ? {}
                : { error: errors[String(index)] })}
            >
              {(field) => (
                <WholeNumberInput
                  {...field}
                  value={limit}
                  onChange={(next) =>
                    setForm(
                      limits.map((each, at) => (at === index ? next : each))
                    )
                  }
                />
              )}
            </Field>
          </FormGridItem>
        ))}
      </FormGrid>
    ),
  };
};

/** Ayarlar > Etiket: the size a product's barcode label is made in. */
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

type Lock = {
  readonly lockedThrough: string;
  readonly reason: string;
  readonly version: number;
};

type LockDialogProps = {
  readonly lock: Lock | null;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

const LockDialog: FC<LockDialogProps> = ({ lock, onClose, onSaved }) => {
  const { call } = useBooks();
  const [through, setThrough] = useState(lock?.lockedThrough ?? "");
  const [reason, setReason] = useState("");
  const [isTouched, setTouched] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async (): Promise<void> => {
    setTouched(true);
    if (through === "") return;
    setSaving(true);
    try {
      await call("settings.period.lock", {
        through,
        reason: reason.trim(),
        ...(lock === null ? {} : { version: lock.version }),
      });
      onSaved();
    } catch (error) {
      setProblem(sayError(error));
    } finally {
      setSaving(false);
    }
  };
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Dönemi kilitle"
      description="Bu güne kadarki kayıtlar eklenemez ve silinemez."
      submitLabel="Kilitle"
      onSubmit={save}
      isSubmitting={isSaving}
      isDirty={through !== (lock?.lockedThrough ?? "") || reason !== ""}
      error={problem ?? undefined}
    >
      <Field
        label="Son gün"
        isRequired
        {...(isTouched && through === "" ? { error: "Günü seçin." } : {})}
      >
        {(field) => (
          <DateField
            {...field}
            value={through}
            onChange={(event) => setThrough(event.target.value)}
          />
        )}
      </Field>
      <Field label="Not">
        {(field) => (
          <Input
            {...field}
            maxLength={200}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
    </WriteFormDialog>
  );
};

/** Ayarlar > Dönem kilidi: a month handed to the accountant is closed to changes. */
const PeriodSettings: FC = () => {
  const { call } = useBooks();
  const act = useAct();
  const [revision, reload] = useRevision();
  const [isLocking, setLocking] = useState(false);
  const load = useLoad(
    () => call<readonly Lock[]>("settings.period.list"),
    [revision]
  );
  const lock = load.data?.[0] ?? null;
  return (
    <SettingsGroup>
      <SettingsRow
        label={
          lock === null
            ? "Kilitli dönem yok"
            : `${formatDate(lock.lockedThrough)} gününe kadar kilitli`
        }
        hint={
          lock === null || lock.reason === ""
            ? "Muhasebecinize verdiğiniz ayı kilitleyin; o günlere kayıt yazılamaz."
            : lock.reason
        }
      >
        {lock === null ? null : (
          <WriteButton
            variant={UIVariant.SECONDARY}
            onClick={() =>
              void act(
                "settings.period.unlock",
                { version: lock.version },
                "Dönem kilidi açıldı."
              ).then(reload)
            }
          >
            Kilidi aç
          </WriteButton>
        )}
        <WriteButton
          variant={UIVariant.SECONDARY}
          onClick={() => setLocking(true)}
        >
          {lock === null ? "Dönemi kilitle" : "Günü değiştir"}
        </WriteButton>
      </SettingsRow>
      {isLocking ? (
        <LockDialog
          lock={lock}
          onClose={() => setLocking(false)}
          onSaved={() => {
            setLocking(false);
            reload();
          }}
        />
      ) : null}
    </SettingsGroup>
  );
};

type Row = Readonly<Record<string, unknown>> & { readonly id: string };

const nameColumn = (label: string) => ({
  key: "name",
  label,
  isAlwaysVisible: true,
  render: (row: Row) => row["name"] as string,
});

/** Ayarlar > Hazır açıklamalar: the sentences the quick movement fills itself with. */
const QuickTextSettings: FC = () => (
  <RecordListSettings<Row>
    record="quick_text"
    label="Hazır açıklamalar"
    addLabel="Hazır açıklama ekle"
    emptyMessage="Henüz hazır açıklama yok."
    fields={[
      "text",
      "shortcut",
      "scope",
      "side",
      "default_amount",
      "sort_order",
    ]}
    columns={[
      {
        key: "text",
        label: "Açıklama",
        isAlwaysVisible: true,
        render: (row) => row["text"] as string,
      },
      {
        key: "shortcut",
        label: "Kısayol",
        render: (row) => (row["shortcut"] as string | null) || "–",
      },
      {
        key: "scope",
        label: "Kullanıldığı yer",
        render: (row) => labelOf(QUICK_TEXT_SCOPES, row["scope"]),
      },
      {
        key: "side",
        label: "Yön",
        render: (row) => labelOf(MOVEMENT_SIDES, row["side"]),
      },
      {
        key: "amount",
        label: "Tutar",
        isMoney: true,
        render: (row) => moneyText(row["default_amount"] as number | null),
      },
    ]}
  />
);

const AccountGroupSettings: FC = () => (
  <RecordListSettings<Row>
    record="party.group"
    label="Cari grupları"
    addLabel="Cari grubu ekle"
    emptyMessage="Henüz cari grubu yok."
    columns={[nameColumn("Grup adı")]}
  />
);

/** Ayarlar > Belge serileri. */
const SeriesSettings: FC = () => (
  <RecordListSettings<Row>
    record="series"
    label="Belge serileri"
    addLabel="Belge serisi ekle"
    emptyMessage="Henüz belge serisi yok."
    columns={[
      {
        key: "prefix",
        label: "Seri",
        isAlwaysVisible: true,
        render: (row) => row["prefix"] as string,
      },
      nameColumn("Ad"),
      {
        key: "document_type",
        label: "Belge türü",
        render: (row) => labelOf(DOCUMENT_TYPES, row["document_type"]),
      },
      {
        key: "is_default",
        label: "Kullanımı",
        render: (row) =>
          row["is_active"] !== true
            ? "Kullanımda değil"
            : row["is_default"] === true
              ? "Kendiliğinden seçilir"
              : "–",
      },
    ]}
  />
);

/** The form's shifts as they are typed ("1,5"), by the part; `page` moves everything. */
type FormFields = {
  readonly paper: FormPaper;
  readonly shifts: Readonly<
    Record<string, { readonly x: string; readonly y: string }>
  >;
};
const PAGE_PART = "page";
const MOVED = [{ id: PAGE_PART, label: "Bütün sayfa" }, ...FORM_PARTS] as const;
/** Millimetres as they are typed; NaN for what is no number. */
const mmOf = (text: string): number =>
  text.trim() === "" ? 0 : Number(text.trim().replace(",", "."));
const mmText = (value: number): string =>
  value === 0 ? "" : String(value).replace(".", ",");

/** Ayarlar > Belge serileri ve form: the letters of the numbers, and the pre-printed invoice. */
const useInvoiceFormSettings = (): Saved => {
  const { print } = useBooks();
  const { form, setForm, errors, isDirty, isSaving, save } =
    useSettingsForm<FormFields>({
      keys: [SETTING.invoiceForm],
      read: (values) => {
        const { page, paper, parts } = (values[SETTING.invoiceForm] ??
          SETTING_DEFAULTS[SETTING.invoiceForm]) as InvoiceForm;
        return {
          paper,
          shifts: Object.fromEntries(
            MOVED.map(({ id }) => {
              const shift = id === PAGE_PART ? page : parts[id];
              return [
                id,
                { x: mmText(shift?.xMm ?? 0), y: mmText(shift?.yMm ?? 0) },
              ];
            })
          ),
        };
      },
      write: ({ paper, shifts }) => {
        const shiftOf = (id: string): FormShift => ({
          xMm: mmOf(shifts[id]?.x ?? ""),
          yMm: mmOf(shifts[id]?.y ?? ""),
        });
        return {
          [SETTING.invoiceForm]: {
            paper,
            page: shiftOf(PAGE_PART),
            parts: Object.fromEntries(
              FORM_PARTS.map(({ id }) => [id, shiftOf(id)])
            ),
          },
        };
      },
      check: ({ shifts }) =>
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
        ),
    });
  const move = (id: string, axis: "x" | "y", text: string): void => {
    if (form === null) return;
    const shift = form.shifts[id] ?? { x: "", y: "" };
    setForm({
      ...form,
      shifts: { ...form.shifts, [id]: { ...shift, [axis]: text } },
    });
  };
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
        {MOVED.flatMap(({ id, label }) =>
          (["x", "y"] as const).map((axis) => (
            <FormGridItem key={`${id}.${axis}`} span={6}>
              <Field
                label={`${label}: ${axis === "x" ? "sağa" : "aşağı"} (mm)`}
                {...(errors[`${id}.${axis}`] === undefined
                  ? {}
                  : { error: errors[`${id}.${axis}`] })}
              >
                {(field) => (
                  <Input
                    {...field}
                    inputMode="decimal"
                    placeholder="0"
                    maxLength={6}
                    value={form?.shifts[id]?.[axis] ?? ""}
                    onChange={(event) => move(id, axis, event.target.value)}
                  />
                )}
              </Field>
            </FormGridItem>
          ))
        )}
        <FormGridItem span={12}>
          <Button
            variant={UIVariant.SECONDARY}
            disabled={isDirty}
            onClick={() =>
              void print({
                output: OUTPUT.invoice,
                record: FORM_TRIAL,
                layout: FORM_LAYOUT,
              })
            }
          >
            Deneme sayfası yazdır
          </Button>
        </FormGridItem>
      </FormGrid>
    ),
  };
};

/** Ayarlar > Gelir ve gider türleri. */
const CashCategorySettings: FC = () => (
  <RecordListSettings<Row>
    record="cash_category"
    label="Gelir ve gider türleri"
    addLabel="Gelir gider türü ekle"
    emptyMessage="Henüz gelir gider türü yok."
    fields={["name", "kind", "parent", "accounting_code"]}
    columns={[
      {
        key: "path",
        label: "Ad",
        isAlwaysVisible: true,
        render: (row) => row["path"] as string,
      },
      {
        key: "kind",
        label: "Tür",
        render: (row) => labelOf(CATEGORY_KINDS, row["kind"]),
      },
      {
        key: "accounting_code",
        label: "Muhasebe hesap kodu",
        render: (row) => (row["accounting_code"] as string | null) ?? "–",
      },
    ]}
  />
);

const TagSettings: FC = () => (
  <RecordListSettings<Row>
    record="party.tag"
    label="Etiketler"
    addLabel="Etiket ekle"
    emptyMessage="Henüz etiket yok."
    columns={[nameColumn("Etiket")]}
  />
);

const ProductGroupSettings: FC = () => (
  <RecordListSettings<Row>
    record="catalog.group"
    label="Ürün grupları"
    addLabel="Ürün grubu ekle"
    emptyMessage="Henüz ürün grubu yok."
    fields={["name", "parent"]}
    columns={[
      nameColumn("Grup adı"),
      {
        key: "count",
        label: "Ürün",
        isNumeric: true,
        render: (row) => String(row["product_count"]),
      },
    ]}
  />
);

const WarehouseSettings: FC = () => (
  <RecordListSettings<Row>
    record="catalog.warehouse"
    label="Depolar"
    addLabel="Depo ekle"
    emptyMessage="Henüz depo yok."
    fields={["code", "name", "kind"]}
    columns={[
      nameColumn("Depo"),
      { key: "code", label: "Kod", render: (row) => row["code"] as string },
      {
        key: "kind",
        label: "Tür",
        render: (row) => labelOf(WAREHOUSE_KINDS, row["kind"]),
      },
      {
        key: "value",
        label: "Stok değeri",
        isMoney: true,
        render: (row) => moneyText(row["value"] as number),
      },
    ]}
  />
);

export {
  AccountGroupSettings,
  CashCategorySettings,
  PeriodSettings,
  ProductGroupSettings,
  QuickTextSettings,
  TagSettings,
  useAgingSettings,
  SeriesSettings,
  useInvoiceFormSettings,
  useLabelSettings,
  WarehouseSettings,
};
