import { fieldError } from "@handijitcom/app-kit";
import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog, useAcceptQuestion } from "@handijitcom/app-kit/react";
import {
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  ReadOnlyValue,
  Select,
  toast,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { moneyText, useBooks } from "../kit";

type Where = "returned" | "kept";
type Place = { readonly id: string; readonly name: string };

type CancelDocumentDialogProps = {
  readonly id: string;
  readonly number: string;
  readonly currency: string;
  /** We sold: the money was taken in. */
  readonly isOurs: boolean;
  /** Only the invoice goes; its sale stays as it is. */
  readonly keepsSale: boolean;
  /** The money that closed it, and the till or bank most of it is in. */
  readonly paid: number;
  readonly paidPlace: string | null;
  /** "İptal et ve düzelt": a new draft with the same lines follows. */
  readonly isFixing: boolean;
  readonly onClose: () => void;
  /** With the new draft's id when one was asked for. */
  readonly onCancelled: (draft: string | null) => void;
};

/** İptal et, İptal et ve düzelt: why (for who wants to say) and what became of the money paid. */
const CancelDocumentDialog: FC<CancelDocumentDialogProps> = ({
  id,
  number,
  currency,
  isOurs,
  keepsSale,
  paid,
  paidPlace,
  isFixing,
  onClose,
  onCancelled,
}) => {
  const { call, say } = useBooks();
  const ask = useAcceptQuestion();
  const [reason, setReason] = useState("");
  const [where, setWhere] = useState<Where | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [isAsked, setAsked] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const isPaid = paid > 0 && !keepsSale;
  const places = useLoad(
    () =>
      isPaid
        ? call<readonly Place[]>("billing.places", { currency })
        : Promise.resolve([]),
    [currency, isPaid]
  );
  const place = chosen ?? paidPlace;
  const options: readonly { readonly value: Where; readonly label: string }[] =
    [
      { value: "returned", label: isOurs ? "Geri verdim" : "Geri aldım" },
      { value: "kept", label: "Hesabında kalsın" },
    ];
  const save = async (): Promise<void> => {
    setAsked(true);
    if (isPaid && where === null) return;
    setSaving(true);
    setFailure(null);
    try {
      const cancelled = await ask((yes) =>
        call<object>("billing.document.cancel", {
          id,
          reason,
          ...(isPaid ? { money: where } : {}),
          ...(where === "returned" && chosen !== null ? { place: chosen } : {}),
          ...yes,
        })
      );
      if (cancelled === null) return;
      const draft = isFixing
        ? await call<{ id: string }>("billing.document.copy", { id })
        : null;
      toast.success(
        draft === null
          ? `${number} iptal edildi.`
          : `${number} iptal edildi. Yenisini düzeltip kesin.`
      );
      onCancelled(draft?.id ?? null);
    } catch (error) {
      setFailure(error);
    } finally {
      setSaving(false);
    }
  };
  const moneyError =
    fieldError(failure, "money") ??
    (isAsked && where === null
      ? isOurs
        ? "Parayı geri mi verdiniz, hesabında mı kalsın? Seçin."
        : "Parayı geri mi aldınız, hesabında mı kalsın? Seçin."
      : undefined);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${number} iptal edilsin mi?`}
      description={
        keepsSale
          ? "Yalnız fatura iptal edilir ve listede İptal olarak kalır. Satış, taksitleri, alınan ödemeler ve stok değişmez; satışın sayfasından yeniden fatura kesin."
          : isFixing
            ? "Bu belge listede İptal olarak kalır. Aynı satırlarla yeni bir taslak açılır; yanlışı düzeltip yeniden kesersiniz."
            : say(
                "Belge listede İptal olarak kalır; borcu ve stok hareketi geri alınır."
              )
      }
      submitLabel={isFixing ? "İptal et ve düzelt" : "Belgeyi iptal et"}
      onSubmit={save}
      reads={[places]}
      isSubmitting={isSaving}
      isDirty={reason !== ""}
      error={
        failure === null || fieldError(failure, "money") !== undefined
          ? undefined
          : sayError(failure)
      }
      size="compact"
      testId="cancel-document"
    >
      <FormGrid>
        {isPaid ? (
          <>
            <FormGridItem span={12}>
              <ReadOnlyValue
                label={isOurs ? "Bu belge için alınan" : "Bu belge için ödenen"}
                value={moneyText(paid, currency)}
              />
            </FormGridItem>
            <FormGridItem span={12}>
              <Field
                label="Bu para"
                isRequired
                {...(moneyError === undefined ? {} : { error: moneyError })}
              >
                {({ id: field }) => (
                  <ChipGroup<Where>
                    id={field}
                    label="Bu para"
                    options={[...options]}
                    value={where}
                    onChange={setWhere}
                  />
                )}
              </Field>
            </FormGridItem>
            {where === "returned" ? (
              <FormGridItem span={12}>
                <Field label={isOurs ? "Nereden verildi" : "Nereye alındı"}>
                  {(field) => (
                    <Select
                      {...field}
                      label={isOurs ? "Nereden verildi" : "Nereye alındı"}
                      value={place ?? ""}
                      onChange={setChosen}
                      options={(places.data ?? []).map((each) => ({
                        value: each.id,
                        label: each.name,
                      }))}
                    />
                  )}
                </Field>
              </FormGridItem>
            ) : null}
            {where === "kept" ? (
              <FormGridItem span={12}>
                <ReadOnlyValue
                  label="Hesabı"
                  value={`${moneyText(paid, currency)} hesabında kalır; açık bir borcu varsa ona sayılır.`}
                />
              </FormGridItem>
            ) : null}
          </>
        ) : null}
        <FormGridItem span={12}>
          <Field label="İptal nedeni">
            {(field) => (
              <Input
                {...field}
                autoComplete="off"
                maxLength={300}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { CancelDocumentDialog };
