import { formatMoney, todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import type { Load } from "@handijitcom/app-kit/program-react";
import {
  useAcceptQuestion,
  useShellNavigate,
} from "@handijitcom/app-kit/react";
import { asPct2 } from "@handijitcom/decimal";
import type { Pct2 } from "@handijitcom/decimal";
import { VAT_TIERS, vatRateOn } from "@handijitcom/domain-tax";
import {
  ExpenseDialog,
  ReverseMovementDialog,
  TransferDialog,
} from "@handijitcom/domain-treasury/react";
import type { ReversibleMovement } from "@handijitcom/domain-treasury/react";
import { toast } from "@handijitcom/ui";
import type { FC } from "react";

import { useBooks } from "../kit";
import type { Page } from "../kit";
import type { Route } from "../routes";
import { closeReceiptNotice } from "./receipt-notice";
import { UnreadDialog } from "./UnreadDialog";

/** A till, a bank or a card as the lists and the dialogs read it. */
type MoneyAccount = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: string;
  readonly currency: string;
  readonly balance: number;
  readonly credit_limit: number | null;
  readonly available: number | null;
  readonly is_active: boolean;
  readonly bank_name: string | null;
  readonly iban: string | null;
};

/** The VAT rates in force today, none first. */
const vatRates = (): readonly Pct2[] => [
  asPct2(0),
  ...VAT_TIERS.flatMap((tier) => vatRateOn(tier, todayIso()) ?? []).sort(
    (a, b) => a - b
  ),
];

const ACTIVE = { filters: { active: true }, limit: 200 };

/** The accounts in use, `first` at the head when it is one of them. */
const useMoneyAccounts = (
  first?: string
): {
  readonly accounts: readonly MoneyAccount[] | null;
  readonly load: Load<unknown>;
} => {
  const { call } = useBooks();
  const load = useLoad(
    () => call<Page<MoneyAccount>>("treasury.account:list", ACTIVE),
    []
  );
  return {
    load,
    accounts:
      load.data === null
        ? null
        : [...load.data.rows].sort(
            (a, b) => Number(b.id === first) - Number(a.id === first)
          ),
  };
};

type EntryDialogProps = {
  readonly kind: "expense" | "income";
  /** The account it is written from; the first of the list otherwise. */
  readonly account?: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** Gider yaz, Gelir yaz: the notice opens the line, where its receipt is kept beside it. */
const EntryDialog: FC<EntryDialogProps> = ({
  kind,
  account,
  onClose,
  onSaved,
}) => {
  const { call } = useBooks();
  const openInShell = useShellNavigate<Route>();
  const { accounts, load } = useMoneyAccounts(account);
  const categories = useLoad(
    () =>
      call<Page<{ id: string; path: string }>>("treasury.category:list", {
        filters: { kind: [kind] },
        limit: 200,
      }),
    [kind]
  );
  if (accounts === null || categories.data === null)
    return (
      <UnreadDialog
        title={kind === "expense" ? "Gider yaz" : "Gelir yaz"}
        reads={[load, categories]}
        onClose={onClose}
      />
    );
  // The till first: what is spent or earned by hand is cash as a rule. A card machine pays for
  // nothing, and nothing is earned into a credit card or a loan.
  const offered = accounts
    .filter(
      ({ id, kind: of }) =>
        id === account ||
        !(kind === "expense" ? ["pos"] : ["credit_card", "loan"]).includes(of)
    )
    .sort(
      (a, b) =>
        Number(b.id === account) - Number(a.id === account) ||
        Number(b.kind === "cash") - Number(a.kind === "cash")
    );
  return (
    <ExpenseDialog
      kind={kind}
      accounts={offered}
      categories={categories.data.rows.map(({ id, path }) => ({
        id,
        name: path,
      }))}
      vatRates={vatRates()}
      today={todayIso()}
      port={{
        save: async ({
          accept,
          accountId,
          amount,
          categoryId,
          date,
          description,
          documentRef,
          rate = null,
          vatRate = null,
        }) => {
          const { id } = await call<{ id: string }>("treasury.quickExpense", {
            account: accountId,
            accept,
            amount,
            category: categoryId,
            kind,
            date,
            description,
            document_ref: documentRef,
            rate,
            vat_rate: vatRate,
          });
          const currency = accounts.find(
            (each) => each.id === accountId
          )?.currency;
          toast.success(
            `${formatMoney(amount, currency)} ${kind === "expense" ? "gider" : "gelir"} yazıldı.`,
            {
              action: {
                label: "Fişini ekle",
                onClick: () =>
                  openInShell({
                    view: "cash-movement",
                    id,
                    tab: "papers",
                  }),
              },
            }
          );
        },
      }}
      onClose={onClose}
      onSaved={() => {
        onSaved();
        onClose();
      }}
    />
  );
};

type MoveDialogProps = {
  readonly from?: string;
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

/** Virman: money from one of the company's own accounts to another. */
const MoveDialog: FC<MoveDialogProps> = ({ from, onClose, onSaved }) => {
  const { call } = useBooks();
  const { accounts, load } = useMoneyAccounts();
  if (accounts === null)
    return <UnreadDialog title="Virman" reads={[load]} onClose={onClose} />;
  return (
    <TransferDialog
      isOpen
      accounts={accounts as never}
      today={todayIso()}
      fromAccountId={(from ?? null) as never}
      port={{
        transfer: async (input) => {
          await call("treasury.transfer", {
            from: input.fromAccountId,
            to: input.toAccountId,
            amount: input.amount,
            to_amount: input.toAmount ?? null,
            from_rate: input.fromRate ?? null,
            to_rate: input.toRate ?? null,
            date: input.date,
            description: input.description ?? null,
            accept: input.accept,
          });
          toast.success("Virman yazıldı.");
          onSaved();
        },
      }}
      onClose={onClose}
    />
  );
};

type TakeBackDialogProps = {
  readonly movement: ReversibleMovement;
  readonly onClose: () => void;
  readonly onDone: () => void;
};

/** Taking a movement back: by its counter-line, or by a correction once its day is closed. */
const TakeBackDialog: FC<TakeBackDialogProps> = ({
  movement,
  onClose,
  onDone,
}) => {
  const { call } = useBooks();
  const ask = useAcceptQuestion();
  const { accounts, load } = useMoneyAccounts();
  if (accounts === null)
    return (
      <UnreadDialog title="Hareketi geri al" reads={[load]} onClose={onClose} />
    );
  return (
    <ReverseMovementDialog
      movement={movement}
      accounts={accounts.filter(
        ({ currency }) => currency === movement.currency
      )}
      isReasonRequired={false}
      port={{
        takeBack: (id, { accountId, reason }) =>
          ask((yes) =>
            call("treasury.movement.takeBack", {
              id,
              reason,
              account: accountId,
              ...yes,
            })
          ),
      }}
      onClose={onClose}
      onDone={() => {
        closeReceiptNotice(movement.id);
        toast.success("Hareket geri alındı.");
        onDone();
      }}
    />
  );
};

export type { MoneyAccount };
export { EntryDialog, MoveDialog, TakeBackDialog };
