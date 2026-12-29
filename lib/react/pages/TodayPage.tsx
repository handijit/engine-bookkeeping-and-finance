import { debtParts } from "@handijitcom/app-kit";
import { useLoad, useSeen } from "@handijitcom/app-kit/program-react";
import {
  HomePage,
  StartChecklist,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { HomeListItem, HomeTile } from "@handijitcom/app-kit/react";
import { formatDate } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { balanceText, moneyText, useAct, useBooks, useRevision } from "../kit";
import type { Page } from "../kit";
import { TYPE_ACTIONS } from "../parts/documents";
import { MovementDialog } from "../parts/MovementDialog";
import type { Route } from "../routes";

type Side = {
  readonly overdue: number;
  readonly today: number;
  readonly week: number;
};
type Today = {
  /** What falls due on each side, in lira. */
  readonly dues: { readonly receivable: Side; readonly payable: Side } | null;
  readonly today: string;
  /** Whoever owes, the latest first, and how many they are. */
  readonly debtors: {
    readonly rows: readonly {
      readonly accountId: string;
      readonly name: string;
      readonly currency: string;
      readonly balance: number;
      readonly overdueDays: number;
      readonly overdueAmount: number;
    }[];
    readonly total: number;
  } | null;
  readonly tasks: {
    readonly items: readonly {
      readonly id: string;
      readonly version: number;
      readonly title: string;
      readonly dueDate: string | null;
      readonly target: { readonly type: string; readonly id: string } | null;
    }[];
    readonly total: number;
  };
  readonly promises: number;
  /** What the program's sector has waiting. */
  readonly waiting: readonly {
    readonly id: string;
    readonly title: string;
    readonly meta: string;
    readonly amount?: number;
    readonly tone: "danger" | "info" | "warning";
    readonly status: string;
    readonly open: { readonly screen: string; readonly id?: string };
  }[];
  readonly critical: number;
  /** What the tills, the banks and the POS hold, in lira. */
  readonly money: number | null;
};

/** What an uninvoiced dispatch's task points at; every other one points at a cari. */
const DOCUMENT = "commercialdocument.document";

const LONG_DAY = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "full",
  timeZone: "UTC",
});

/** Bugün (TASARIM section 3): who is late, what was promised for today, what is running out. */
const TodayPage: FC<{
  /** The sector's first action, in place of the engine's. */
  readonly primary?: {
    readonly label: string;
    readonly route: Route;
    readonly isNew?: boolean;
  };
}> = ({ primary }) => {
  const { call, has, lower, term } = useBooks();
  const act = useAct();
  const navigation = useNavigation<Route>();
  const [revision, reload] = useRevision();
  const [isWriting, setWriting] = useState(false);
  const { isSeen, markSeen } = useSeen("start-checklist");
  const load = useLoad(() => call<Today>("dashboard.today"), [revision]);
  // The first jobs are asked for only while their card is on screen.
  const start = useLoad(async () => {
    if (isSeen !== false) return null;
    const count = async (channel: string): Promise<number> =>
      (await call<Page<unknown>>(channel, { limit: 1 })).total;
    const [accounts, movements, products] = await Promise.all([
      count("party.account:list"),
      count("party.movement:list"),
      has("catalog") ? count("catalog.product:list") : 0,
    ]);
    return { accounts, movements, products };
  }, [isSeen, revision]);
  const { data } = load;
  const go = (route: Route) => () => navigation.navigate(route);
  const late = (data?.debtors?.rows ?? []).filter(
    ({ overdueDays }) => overdueDays > 0
  );
  const tiles: HomeTile[] =
    data === null
      ? []
      : [
          ...(data.debtors === null
            ? []
            : [
                {
                  id: "debtors",
                  label: "Ödenmemiş alacaklar",
                  // How many they are, not how much: what is owed in dollars is in no lira sum.
                  count: `${String(data.debtors.total)} ${lower("account")}`,
                  tone:
                    late.length > 0 ? ("danger" as const) : ("info" as const),
                  hint: "Borçluları aç",
                  onOpen: go({ view: "accounts", tab: "debtors" }),
                },
              ]),
          ...(data.dues === null
            ? []
            : [
                {
                  id: "collect-today",
                  label: "Bugün tahsil edilecek",
                  count: moneyText(data.dues.receivable.today),
                  tone: "info" as const,
                  hint: `${term("due.plural")} listesini aç`,
                  onOpen: go({
                    view: "dues",
                    tab: "all",
                    day: data.today,
                    side: "receivable",
                  }),
                },
                {
                  id: "pay-today",
                  label: "Bugün ödenecek",
                  count: moneyText(data.dues.payable.today),
                  tone: "warning" as const,
                  hint: `${term("due.plural")} listesini aç`,
                  onOpen: go({
                    view: "dues",
                    tab: "all",
                    day: data.today,
                    side: "payable",
                  }),
                },
              ]),
          {
            id: "promises",
            label: "Günü gelen ödeme sözü",
            count: data.promises,
            tone: "warning",
            hint: "Görevleri aç",
            onOpen: go({ view: "tasks", only: "promises" }),
          },
          ...(data.money === null
            ? []
            : [
                {
                  id: "money",
                  label: "Kasa ve banka",
                  count: moneyText(data.money),
                  tone: "info" as const,
                  hint: "Kasaları aç",
                  onOpen: go({ view: "treasury" }),
                },
              ]),
          ...(has("catalog")
            ? [
                {
                  id: "critical",
                  label: "Kritik stok",
                  count: data.critical,
                  tone: "warning" as const,
                  hint: "Ürünleri aç",
                  onOpen: go({ view: "products", tab: "critical" }),
                },
              ]
            : []),
        ];
  const waiting: HomeListItem[] = [
    ...(data?.waiting ?? []).map(
      ({ amount, id, meta, open, status, title, tone }) => ({
        id,
        title,
        meta,
        ...(amount === undefined ? {} : { amount: moneyText(amount) }),
        status: { label: status, tone },
        onOpen: go({
          view: `sector:${open.screen}`,
          ...(open.id === undefined ? {} : { id: open.id }),
        }),
      })
    ),
    ...(data?.tasks.items ?? []).map((task): HomeListItem => ({
      id: task.id,
      title: task.title,
      meta: task.dueDate === null ? "" : `Günü: ${formatDate(task.dueDate)}`,
      onOpen: go(
        task.target === null
          ? { view: "tasks" }
          : task.target.type === DOCUMENT
            ? { view: "document", id: task.target.id }
            : { view: "account", id: task.target.id, tab: "notes" }
      ),
      action: {
        label: "Yapıldı",
        isWrite: true,
        onClick: () =>
          act(
            "reminders.task.complete",
            { id: task.id, version: task.version, note: "" },
            "Görev yapıldı."
          ).then(reload),
      },
    })),
    ...late.map((debtor): HomeListItem => {
      const debt = debtParts(debtor);
      return {
        id: debtor.accountId,
        title: debtor.name,
        // The mark says what is late: a part of the debt with its days, or the days of all of it.
        amount:
          debt.lateness === "whole"
            ? balanceText(debtor.balance, debtor.currency)
            : debt.owed,
        status: {
          label: debt.late ?? `${String(debtor.overdueDays)} gün gecikti`,
          tone: "danger",
        },
        onOpen: go({ view: "account", id: debtor.accountId }),
      };
    }),
  ];
  const started = start.data;
  return (
    <>
      <HomePage
        {...(data === null
          ? {}
          : {
              subtitle: LONG_DAY.format(new Date(`${data.today}T12:00:00Z`)),
            })}
        primaryAction={
          primary !== undefined
            ? {
                label: primary.label,
                isWrite: true,
                ...(primary.isNew === true ? { isNew: true } : {}),
                onClick: go(primary.route),
              }
            : has("billing")
              ? {
                  label: TYPE_ACTIONS.sales_invoice.create,
                  isWrite: true,
                  isNew: true,
                  onClick: go({ view: "document-edit", type: "sales_invoice" }),
                }
              : {
                  label: "Hızlı hareket",
                  isWrite: true,
                  isNew: true,
                  onClick: () => setWriting(true),
                }
        }
        tiles={tiles}
        nextUp={waiting}
        onShowAll={go({ view: "tasks" })}
        emptyNextUp={{
          text: "Bekleyen iş yok.",
          tip: `Vadesi geçen borçlar ve günü gelen ödeme sözleri burada görünür.`,
        }}
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
        {...(started === null || isSeen !== false
          ? {}
          : {
              checklist: (
                <StartChecklist
                  onDismiss={() => void markSeen()}
                  items={[
                    {
                      id: "accounts",
                      label: `İlk ${lower("account.acc")} ekleyin ya da Excel'den alın`,
                      isDone: started.accounts > 0,
                      actionLabel: "Aç",
                      onSelect: go({ view: "accounts" }),
                    },
                    {
                      id: "movements",
                      label: "İlk borcu ya da alacağı yazın",
                      isDone: started.movements > 0,
                      actionLabel: "Yaz",
                      onSelect: () => setWriting(true),
                    },
                    ...(has("catalog")
                      ? [
                          {
                            id: "products",
                            label: `${term("product.plural")} listenizi oluşturun`,
                            isDone: started.products > 0,
                            actionLabel: "Aç",
                            onSelect: go({ view: "products" }),
                          },
                        ]
                      : []),
                  ]}
                />
              ),
            })}
      />
      {isWriting ? (
        <MovementDialog onClose={() => setWriting(false)} onSaved={reload} />
      ) : null}
    </>
  );
};

export { TodayPage };
