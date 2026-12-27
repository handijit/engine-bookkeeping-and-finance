import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { Alert, Field, Input, toast } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { useBooks } from "../kit";
import { AccountField } from "./AccountField";
import type { AccountRow } from "./AccountField";

type MergeDialogProps = {
  /** The cari that stays. */
  readonly keep: AccountRow & { readonly tax_number: string | null };
  readonly onClose: () => void;
  readonly onMerged: () => void;
};

/** Birleştir: the card that goes leaves everything it has to the one that stays. */
const MergeDialog: FC<MergeDialogProps> = ({ keep, onClose, onMerged }) => {
  const { call, lower, say } = useBooks();
  const [chosen, setChosen] = useState<AccountRow | null>(null);
  const [reason, setReason] = useState("");
  const [isTouched, setTouched] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The card most like this one is offered first; another is found by its name.
  const like = useLoad(async (): Promise<AccountRow | null> => {
    const [first] = await call<readonly { id: string }[]>(
      "party.duplicates.find",
      {
        name: keep.name,
        phone: keep.phone ?? "",
        tax_number: keep.tax_number ?? "",
        exclude: keep.id,
      }
    );
    return first === undefined
      ? null
      : call<AccountRow>("party.account:get", first.id);
  }, [keep.id]);
  const goes = chosen ?? like.data;
  const merge = async (): Promise<void> => {
    setTouched(true);
    if (goes === null) return;
    setSaving(true);
    setProblem(null);
    try {
      await call("party.duplicates.merge", {
        keep: keep.id,
        merge: goes.id,
        reason: reason.trim(),
      });
      toast.success(`${goes.name}, ${keep.name} ile birleştirildi.`);
      onMerged();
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
      title={`${keep.name} ile birleştir`}
      submitLabel="Birleştir"
      onSubmit={merge}
      // The card that is offered; one that was picked waits for nothing.
      reads={chosen === null ? [like] : []}
      isSubmitting={isSaving}
      isDirty={chosen !== null || reason !== ""}
      error={problem ?? undefined}
      testId="merge-dialog"
    >
      <AccountField
        label={`Kapatılacak ${lower("account")}`}
        value={goes}
        onChange={setChosen}
        except={keep.id}
        error={isTouched && goes === null ? "Birini seçin." : undefined}
      />
      <Field label="Neden">
        {(field) => (
          <Input
            {...field}
            maxLength={200}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
      <Alert tone="warning">
        {goes === null
          ? say(
              `Seçilen cari kapanır; hareketleri, borcu, notları ve belgeleri ${keep.name} altında toplanır.`
            )
          : `${goes.name} kapanır; hareketleri, borcu, notları ve belgeleri ${keep.name} altında toplanır.`}{" "}
        Yanlış kaydı seçtiyseniz, buraya yeni bir işlem yazılana kadar Diğer
        işlemler › Birleştirmeyi geri al ile dönersiniz.
      </Alert>
    </WriteFormDialog>
  );
};

export { MergeDialog };
