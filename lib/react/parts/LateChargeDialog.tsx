import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import { useLanding, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  DataTable,
  EmptyState,
  formatDate,
  FormGrid,
  FormGridItem,
  ReadOnlyValue,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { moneyText, useBooks } from "../kit";
import type { Route } from "../routes";
import { closedColumns } from "./cells";

type Line = {
  readonly baseId: string;
  readonly reference: string;
  readonly dueDate: string;
  readonly daysLate: number;
  readonly open: number;
  readonly amount: number;
};
type Suggestion = {
  readonly currency: string;
  readonly total: number;
  readonly lines: readonly Line[];
};

type LateChargeDialogProps = {
  readonly account: { readonly id: string; readonly name: string };
  readonly onClose: () => void;
};

/** Vade farkı faturası: the interest of each late debt, and the draft that asks for it. */
const LateChargeDialog: FC<LateChargeDialogProps> = ({ account, onClose }) => {
  const { call, say } = useBooks();
  const land = useLanding<Route>();
  const [failure, setFailure] = useState<unknown>(null);
  const [isSaving, setSaving] = useState(false);
  const load = useLoad(
    () =>
      call<Suggestion>("schedules.lateCharge.suggest", { account: account.id }),
    [account.id]
  );
  const suggestion = load.data;
  const isEmpty = suggestion !== null && suggestion.lines.length === 0;
  const save = async (): Promise<void> => {
    if (isEmpty) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      const { id } = await call<{ id: string }>("schedules.lateCharge.draft", {
        account: account.id,
      });
      land({ view: "document-edit", id });
    } catch (error) {
      setFailure(error);
      setSaving(false);
    }
  };
  const problem = failure === null ? load.error : sayError(failure);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Vade farkı faturası · ${account.name}`}
      submitLabel={isEmpty ? "Tamam" : "Taslağı hazırla"}
      onSubmit={save}
      isSubmitting={isSaving || suggestion === null}
      size="standard"
      error={problem ?? undefined}
      testId="late-charge-dialog"
    >
      {isEmpty ? (
        <EmptyState
          title="Faiz işleyecek geciken borç yok."
          description={say(
            "Aylık gecikme faizini Cariler › Kurallar'da yazın; borç geciktikçe vade farkı burada görünür."
          )}
        />
      ) : (
        <FormGrid>
          <FormGridItem span={12}>
            <DataTable<Line>
              label="Geciken borçlar"
              rows={suggestion?.lines ?? []}
              isLoading={suggestion === null}
              getRowKey={(line) => line.baseId}
              columns={closedColumns("computed", [
                {
                  key: "reference",
                  label: "Belge",
                  isAlwaysVisible: true,
                  render: ({ reference }) => reference || "Borç",
                },
                {
                  key: "due",
                  label: "Vade",
                  render: ({ dueDate }) => formatDate(dueDate),
                },
                {
                  key: "late",
                  label: "Geciken gün",
                  isNumeric: true,
                  render: ({ daysLate }) => String(daysLate),
                },
                {
                  key: "open",
                  label: "Kalan",
                  isMoney: true,
                  render: ({ open }) => moneyText(open, suggestion?.currency),
                },
                {
                  key: "amount",
                  label: "Faiz",
                  isMoney: true,
                  isAlwaysVisible: true,
                  render: ({ amount }) =>
                    moneyText(amount, suggestion?.currency),
                },
              ])}
            />
          </FormGridItem>
          <FormGridItem span={12}>
            <ReadOnlyValue
              label="Toplam faiz (KDV hariç)"
              value={moneyText(suggestion?.total ?? null, suggestion?.currency)}
            />
          </FormGridItem>
        </FormGrid>
      )}
    </WriteFormDialog>
  );
};

export { LateChargeDialog };
