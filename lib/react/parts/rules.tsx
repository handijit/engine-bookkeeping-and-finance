import {
  sayError,
  useLoad,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import { WholeNumberInput } from "@handijitcom/app-kit/react";
import {
  SETTING,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import {
  Alert,
  Button,
  Field,
  FormGrid,
  FormGridItem,
  PercentInput,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import { useState } from "react";
import type { ReactElement } from "react";

import { useBooks } from "../kit";

// The rules of a page's Kurallar tab.

type Saved = {
  readonly content: ReactElement;
  readonly onSave: () => Promise<void>;
  readonly isDirty: boolean;
  readonly isSaving: boolean;
};

const LIMITS = ["İlk sütun", "İkinci sütun", "Üçüncü sütun"] as const;

/** The days the aging columns are split by. */
const useAgingRule = (): Saved => {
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

type Rule = {
  readonly version: number | null;
  readonly earlyPct: number;
  readonly earlyMinDays: number;
  readonly latePct: number;
  readonly graceDays: number;
};
/** The rule as it is typed. */
type RuleForm = {
  readonly earlyPct: number | null;
  readonly earlyMinDays: string;
  readonly latePct: number | null;
  readonly graceDays: string;
};
const formOf = (rule: Rule): RuleForm => ({
  earlyPct: rule.earlyPct,
  earlyMinDays: String(rule.earlyMinDays),
  latePct: rule.latePct,
  graceDays: String(rule.graceDays),
});

/** The discount of an early payment and the interest of a late one. */
const usePaymentRule = (): Saved => {
  const { call } = useBooks();
  const load = useLoad(() => call<Rule>("schedules.rule.get"), []);
  // What was saved here goes before what was read.
  const [saved, setSaved] = useState<Rule | null>(null);
  const [typed, setTyped] = useState<RuleForm | null>(null);
  const [isSaving, setSaving] = useState(false);
  const rule = saved ?? load.data;
  const stored = rule === null ? null : formOf(rule);
  const form = typed ?? stored;
  const save = async (): Promise<void> => {
    if (rule === null || form === null) return;
    setSaving(true);
    try {
      setSaved(
        await call<Rule>("schedules.rule.save", {
          version: rule.version,
          earlyPct: form.earlyPct ?? 0,
          earlyMinDays: Number(form.earlyMinDays),
          latePct: form.latePct ?? 0,
          graceDays: Number(form.graceDays),
        })
      );
      setTyped(null);
      toast.success("Kaydedildi.");
    } catch (error) {
      toast.error(sayError(error));
    } finally {
      setSaving(false);
    }
  };
  const change = (part: Partial<RuleForm>): void => {
    if (form !== null) setTyped({ ...form, ...part });
  };
  return {
    isDirty: typed !== null && JSON.stringify(typed) !== JSON.stringify(stored),
    isSaving,
    onSave: save,
    content: (
      <FormGrid>
        {rule === null && load.error !== null ? (
          <FormGridItem span={12}>
            <Alert
              tone="danger"
              action={
                <Button
                  type="button"
                  variant={UIVariant.SECONDARY}
                  onClick={load.reload}
                >
                  Yeniden dene
                </Button>
              }
            >
              {load.error}
            </Alert>
          </FormGridItem>
        ) : null}
        <FormGridItem span={6}>
          <Field label="Erken ödeme iskontosu (%)">
            {(field) => (
              <PercentInput
                {...field}
                value={form?.earlyPct ?? null}
                onChange={(earlyPct) => change({ earlyPct })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Vadeden en az kaç gün önce">
            {(field) => (
              <WholeNumberInput
                {...field}
                value={form?.earlyMinDays ?? ""}
                onChange={(earlyMinDays) => change({ earlyMinDays })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Aylık gecikme faizi (%)">
            {(field) => (
              <PercentInput
                {...field}
                value={form?.latePct ?? null}
                onChange={(latePct) => change({ latePct })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <Field label="Faiz işlemeyen ilk gün sayısı">
            {(field) => (
              <WholeNumberInput
                {...field}
                value={form?.graceDays ?? ""}
                onChange={(graceDays) => change({ graceDays })}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    ),
  };
};

export type { Saved };
export { useAgingRule, usePaymentRule };
