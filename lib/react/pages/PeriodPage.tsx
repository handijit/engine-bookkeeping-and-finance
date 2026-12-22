import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import {
  Page,
  SettingsGroup,
  SettingsRow,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  DateField,
  Field,
  formatDate,
  Input,
  UIVariant,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { useAct, useBooks, useRevision } from "../kit";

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

/** Dönem kapanışı, at the head of Raporlar: a month handed to the accountant is closed to changes. */
const PeriodPage: FC = () => {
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
    <Page title="Dönem kapanışı" layout="scroll" testId="period">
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
              type="button"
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
            type="button"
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
    </Page>
  );
};

export { PeriodPage };
