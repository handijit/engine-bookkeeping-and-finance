import { formatPct, todayIso } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  sayError,
  useLoad,
  useCompanyVatRate,
  useProgramRecordCells,
} from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  useAcceptQuestion,
  useNavigation,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { addDays, getIsoWeekday } from "@handijitcom/date";
import {
  DUE_DIRECTIONS,
  DUE_KINDS,
  DUE_STATES,
  FREQUENCIES,
  OUTPUT,
  RECURRING_KINDS,
  RECURRING_STATES,
} from "@handijitcom/engine-bookkeeping-and-finance";
import {
  Button,
  ConfirmDialog,
  DataTable,
  formatDate,
  formatPhone,
  RecordLink,
  StatusBadge,
  TableCheckbox,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import {
  countText,
  MoreRows,
  moneyText,
  useAct,
  useBooks,
  useList,
  useRevision,
  useSettled,
} from "../kit";
import type { Page } from "../kit";
import type { AccountRow } from "../parts/AccountField";
import { PlannedPaymentDialog, PostponeDialog } from "../parts/DueDialogs";
import type { DueRow } from "../parts/DueDialogs";
import { FilterDialog, isFiltering } from "../parts/FilterDialog";
import type { Filters } from "../parts/FilterDialog";
import { CollectDialog, PaymentDialog } from "../parts/PaymentDialog";
import { UnreadDialog } from "../parts/UnreadDialog";
import type { DuesTab, Route } from "../routes";
import { closedColumns, filledColumns } from "../parts/cells";

type RecurringRow = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: string;
  readonly frequency: string;
  readonly next_on: string | null;
  readonly amount: number;
  readonly currency: string;
  /** Whom it bills; where it is paid from. */
  readonly account_name: string | null;
  readonly place_name: string | null;
  readonly note: string | null;
  readonly state: "active" | "stuck" | "paused" | "ended";
};

/** Monday to Sunday of a day's week. */
const weekOf = (
  day: string
): { readonly from: string; readonly to: string } => {
  const from = addDays(day, 1 - getIsoWeekday(day));
  return { from, to: addDays(from, 6) };
};

/** A cheque is paid by its own steps, and no other day can be agreed for it. */
const isCheque = ({ kind }: DueRow): boolean =>
  kind === "cheque" || kind === "promissory_note";

const TABS: readonly {
  readonly id: DuesTab;
  readonly label: string;
  readonly filters: (today: string) => Filters;
  readonly empty: string;
}[] = [
  {
    id: "week",
    label: "Bu hafta",
    filters: (today) => ({ date: weekOf(today) }),
    empty: "Bu hafta vadesi gelen yok.",
  },
  {
    id: "today",
    label: "Bugün",
    filters: () => ({ state: ["today"] }),
    empty: "Bugün vadesi gelen yok.",
  },
  {
    id: "overdue",
    label: "Geciken",
    filters: () => ({ state: ["overdue"] }),
    empty: "Geciken yok.",
  },
  {
    id: "upcoming",
    label: "Yaklaşan",
    filters: () => ({ state: ["today", "waiting"] }),
    empty: "Yaklaşan vade yok.",
  },
  {
    id: "recurring",
    label: "Tekrarlayanlar",
    filters: () => ({}),
    empty: "Henüz tekrarlayan kayıt yok.",
  },
  {
    id: "all",
    label: "Tümü",
    filters: () => ({}),
    empty: "Açık vade yok.",
  },
];

const RECURRING_FIELDS = [
  "name",
  "kind",
  "account",
  "category",
  "place",
  "amount",
  "vat_rate",
  "frequency",
  "start",
  "end",
  "note",
] as const;
const STATE_TONES = {
  overdue: "danger",
  today: "warning",
  waiting: "neutral",
} as const;
const RECURRING_TONES = {
  active: "info",
  stuck: "danger",
  paused: "neutral",
  ended: "neutral",
} as const;

type Open =
  | { readonly kind: "pay" | "postpone" | "skip"; readonly due: DueRow }
  | { readonly kind: "record"; readonly row: RecurringRow | null }
  | { readonly kind: "remove"; readonly row: RecurringRow }
  | { readonly kind: "filter" | "collect" };

type DuesPageProps = {
  readonly tab?: DuesTab;
  /** The one day a calendar opened the list for. */
  readonly day?: string;
  /** Only what is to be collected, or to be paid. */
  readonly side?: "receivable" | "payable";
};

/** Vadeler (ListPage): what is to be collected and paid by its day, and what repeats. */
const DuesPage: FC<DuesPageProps> = ({ tab = "week", day, side }) => {
  const { call, choice, lower, printMerged, recordOf, say, term } = useBooks();
  const ask = useAcceptQuestion();
  const act = useAct();
  const navigation = useNavigation<Route>();
  const today = todayIso();
  const [search, setSearch] = useTabState("search", "");
  const settled = useSettled(search).trim();
  const [filters, setFilters] = useTabState<Filters>("filters", {
    ...(day === undefined ? {} : { date: { from: day, to: day } }),
    ...(side === undefined ? {} : { direction: [side] }),
  });
  /** What the route opened the list on holds until another filter is chosen: asked again, it opens on it. */
  const narrow = (next: Filters): void => {
    setFilters(next);
    navigation.replace({ view: "dues", tab });
  };
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const [open, setOpen] = useState<Open | null>(null);
  const [revision, reload] = useRevision();
  const { empty, filters: ownOf } = TABS.find(
    ({ id }) => id === tab
  ) as (typeof TABS)[number];
  const isRecurring = tab === "recurring";
  const counts = useLoad(async () => {
    const totals = await Promise.all(
      TABS.map(({ filters: of, id }) =>
        call<Page<unknown>>(
          id === "recurring"
            ? "schedules.recurring:list"
            : "schedules.due:list",
          { filters: of(today), limit: 1 }
        )
      )
    );
    return Object.fromEntries(
      TABS.map(({ id }, index) => [id, totals[index]?.total ?? 0])
    ) as Record<DuesTab, number>;
  }, [revision, today]);
  const query = {
    ...(settled === "" ? {} : { search: settled }),
    filters: { ...filters, ...ownOf(today) },
  };
  const dues = useList<DueRow>(
    isRecurring ? null : "schedules.due:list",
    query,
    revision
  );
  const recurring = useList<RecurringRow>(
    isRecurring ? "schedules.recurring:list" : null,
    query,
    revision
  );
  const list = isRecurring ? recurring : dues;
  const shown = list.data?.rows.length ?? 0;
  const close = (): void => setOpen(null);
  const saved = (): void => {
    close();
    reload();
  };
  // Money for a cari is taken in its own dialog, which wants the cari's balance.
  const paidFor = open?.kind === "pay" ? open.due : null;
  const account = useLoad(
    async () =>
      paidFor === null || paidFor.account === null
        ? null
        : call<AccountRow>("party.account:get", paidFor.account),
    [paidFor?.id]
  );
  /** Writes what is due of one record now, and says why when it cannot be. */
  const runNow = async (id: string, name: string): Promise<void> => {
    try {
      const run = await ask((yes) =>
        call<{ refused: readonly { readonly message: string }[] }>(
          "schedules.recurring.run",
          { id, ...yes }
        )
      );
      if (run === null) return;
      const [problem] = run.refused;
      if (problem === undefined) toast.success(`${name} yazıldı.`);
      else toast.error(problem.message);
    } catch (error) {
      toast.error(sayError(error));
    }
    reload();
  };

  const tick: DataTableColumn<DueRow> = {
    key: "tick",
    srLabel: "Seç",
    isAlwaysVisible: true,
    render: (due) => {
      const { account: owner, direction, id, name, reference } = due;
      return direction === "receivable" && owner !== null && !isCheque(due) ? (
        <TableCheckbox
          label={`${[name, reference].filter(Boolean).join(" ")} seç`}
          checked={ticked.includes(id)}
          onChange={() =>
            setTicked((all) =>
              all.includes(id)
                ? all.filter((each) => each !== id)
                : [...all, id]
            )
          }
        />
      ) : null;
    },
  };
  const columns: DataTableColumn<DueRow>[] = [
    ...(tab === "overdue" ? [tick] : []),
    {
      key: "name",
      label: say("Cari ya da ödeme"),
      isAlwaysVisible: true,
      render: (row) => row.name,
    },
    {
      key: "contents",
      label: "Ne için",
      render: ({ contents, description, kind }) =>
        contents || description || choice(DUE_KINDS, kind),
    },
    {
      key: "receivable",
      label: "Tahsil edilecek",
      isMoney: true,
      render: ({ currency, direction, open_amount: left }) =>
        direction === "receivable" ? (
          <strong>{moneyText(left, currency)}</strong>
        ) : (
          ""
        ),
    },
    {
      key: "payable",
      label: "Ödenecek",
      isMoney: true,
      render: ({ currency, direction, open_amount: left }) =>
        direction === "payable" ? (
          <strong>{moneyText(left, currency)}</strong>
        ) : (
          ""
        ),
    },
    // Of one paid in part: what it was, and what came of it.
    {
      key: "amount",
      label: "Tutar",
      isMoney: true,
      render: ({ amount, currency }) => moneyText(amount, currency),
    },
    {
      key: "paid",
      label: "Ödenen",
      isMoney: true,
      render: ({ amount, currency, open_amount: left }) =>
        amount > left ? moneyText(amount - left, currency) : "",
    },
    {
      key: "state",
      label: "Durum",
      render: ({ days_late: late, state }) => (
        <StatusBadge tone={STATE_TONES[state]}>
          {state === "overdue"
            ? `${String(late)} gün gecikti`
            : choice(DUE_STATES, state)}
        </StatusBadge>
      ),
    },
    {
      key: "due_date",
      label: "Vade",
      isAlwaysVisible: true,
      render: (row) => formatDate(row.due_date),
    },
    {
      key: "kind",
      label: "Belge",
      render: ({ kind, reference }) => reference || choice(DUE_KINDS, kind),
    },
    {
      key: "phone",
      label: "Telefon",
      render: (row) => (row.phone === null ? "" : formatPhone(row.phone)),
    },
    {
      key: "actions",
      srLabel: "İşlemler",
      align: "end",
      isAlwaysVisible: true,
      render: (due) =>
        isCheque(due) ? (
          <Button
            type="button"
            variant={UIVariant.GHOST}
            size={UISize.SMALL}
            onClick={() => openSource(due)}
          >
            Aç
          </Button>
        ) : (
          <>
            <WriteButton
              type="button"
              variant={UIVariant.GHOST}
              size={UISize.SMALL}
              onClick={() => setOpen({ kind: "pay", due })}
            >
              {due.direction === "receivable" ? "Tahsil et" : "Öde"}
            </WriteButton>
            <WriteButton
              type="button"
              variant={UIVariant.GHOST}
              size={UISize.SMALL}
              onClick={() => setOpen({ kind: "postpone", due })}
            >
              Ertele
            </WriteButton>
            {due.kind === "planned" ? (
              <WriteButton
                type="button"
                variant={UIVariant.GHOST}
                size={UISize.SMALL}
                onClick={() => setOpen({ kind: "skip", due })}
              >
                Kaldır
              </WriteButton>
            ) : null}
          </>
        ),
    },
  ];
  const dueRows = dues.data?.rows ?? [];
  // A side with nothing on it is not drawn, nor what was paid where nothing was.
  const isDrawn: Readonly<Record<string, (row: DueRow) => boolean>> = {
    receivable: ({ direction }) => direction === "receivable",
    payable: ({ direction }) => direction === "payable",
    amount: ({ amount, open_amount: left }) => amount > left,
    paid: ({ amount, open_amount: left }) => amount > left,
    phone: ({ phone }) => phone !== null,
  };
  const shownColumns = columns.filter(({ key }) => {
    const drawn = isDrawn[key as string];
    return drawn === undefined || dueRows.some(drawn);
  });
  const cells = useProgramRecordCells<RecurringRow>("recurring", {
    onChanged: reload,
  });
  const recurringColumns: DataTableColumn<RecurringRow>[] = [
    {
      key: "name",
      label: "Ad",
      isAlwaysVisible: true,
      readOnly: "page",
      render: (row) => (
        <RecordLink onOpen={() => setOpen({ kind: "record", row })}>
          {row.name}
        </RecordLink>
      ),
    },
    {
      key: "kind",
      label: "Günü gelince",
      readOnly: "page",
      render: (row) => choice(RECURRING_KINDS, row.kind),
    },
    {
      key: "account_name",
      label: term("account"),
      readOnly: "page",
      render: (row) => row.account_name ?? "",
    },
    {
      key: "place_name",
      label: "Nereden ödeniyor",
      readOnly: "page",
      render: (row) => row.place_name ?? "",
    },
    {
      key: "frequency",
      label: "Ne sıklıkta",
      ...cells("frequency"),
      render: (row) => choice(FREQUENCIES, row.frequency),
    },
    {
      key: "next_on",
      label: "Sıradaki gün",
      readOnly: "computed",
      render: (row) => (row.next_on === null ? "–" : formatDate(row.next_on)),
    },
    {
      key: "state",
      label: "Durum",
      readOnly: "computed",
      render: ({ state }) => (
        <StatusBadge tone={RECURRING_TONES[state]}>
          {choice(RECURRING_STATES, state)}
        </StatusBadge>
      ),
    },
    {
      key: "amount",
      label: "Tutar",
      isMoney: true,
      isAlwaysVisible: true,
      ...cells("amount"),
      render: (row) => moneyText(row.amount, row.currency),
    },
    {
      key: "actions",
      srLabel: "İşlemler",
      align: "end",
      isAlwaysVisible: true,
      render: (row) => (
        <>
          {row.state === "stuck" ? (
            <WriteButton
              type="button"
              variant={UIVariant.GHOST}
              size={UISize.SMALL}
              onClick={() => runNow(row.id, row.name)}
            >
              Şimdi yaz
            </WriteButton>
          ) : null}
          {row.state === "active" || row.state === "paused" ? (
            <WriteButton
              type="button"
              variant={UIVariant.GHOST}
              size={UISize.SMALL}
              onClick={() =>
                act(
                  "schedules.recurring:save",
                  {
                    id: row.id,
                    version: row.version,
                    is_active: row.state === "paused",
                  },
                  row.state === "paused"
                    ? `${row.name} yeniden başladı.`
                    : `${row.name} durduruldu.`
                ).then(reload)
              }
            >
              {row.state === "paused" ? "Sürdür" : "Durdur"}
            </WriteButton>
          ) : null}
          <WriteButton
            type="button"
            variant={UIVariant.GHOST}
            size={UISize.SMALL}
            onClick={() => setOpen({ kind: "remove", row })}
          >
            Sil
          </WriteButton>
        </>
      ),
    },
  ];
  /** What a line came from: its document, its cari, or the record that repeats. */
  const openSource = (due: DueRow): void => {
    if (isCheque(due))
      navigation.navigate({ view: "cheque", id: due.source_id });
    else if (due.kind === "planned") setOpen({ kind: "pay", due });
    else if (due.document !== null)
      navigation.navigate({ view: "document", id: due.document });
    else if (due.account !== null)
      navigation.navigate({
        view: "account",
        id: due.account,
        tab: "statement",
      });
  };
  const letters = [
    ...new Set(
      (dues.data?.rows ?? [])
        .filter(
          ({ days_late: late, direction, id }) =>
            ticked.includes(id) && direction === "receivable" && late > 0
        )
        .flatMap(({ account: owner }) => owner ?? [])
    ),
  ];
  const asked = filters["date"] as { from?: string; to?: string } | undefined;
  const ways = (filters["direction"] ?? []) as readonly string[];
  const companyRate = useCompanyVatRate();
  const definition = recordOf(isRecurring ? "recurring" : "due");
  const add = {
    label: `Yeni ${lower("recurring")}`,
    onClick: () => setOpen({ kind: "record", row: null }),
  };
  return (
    <>
      <ListPage
        title={term("due.plural")}
        // Opened for one day by the calendar or by Bugün, the list says which. The line is always
        // there: a tab pressed drops the day, and the tabs stay in their place.
        subtitle={[
          ...(asked?.from === undefined || asked.from !== asked.to
            ? []
            : [formatDate(asked.from)]),
          ways.length === 1
            ? choice(DUE_DIRECTIONS, ways[0] as string)
            : "Tahsil edilecek ve ödenecek",
        ].join(" · ")}
        primaryAction={
          isRecurring
            ? add
            : {
                label: "Tahsil et",
                isWrite: true,
                onClick: () => setOpen({ kind: "collect" }),
              }
        }
        moreActions={[
          ...(isRecurring
            ? []
            : [
                {
                  id: "recurring",
                  label: add.label,
                  onSelect: add.onClick,
                  isWrite: true,
                },
              ]),
          {
            id: "calendar",
            label: "Takvim görünümü",
            onSelect: () => navigation.navigate({ view: "due-calendar" }),
          },
          {
            id: "report",
            label: "Vadesi gelen ve geçenler raporu",
            onSelect: () =>
              navigation.navigate({ view: "report", id: "schedules.dues" }),
          },
        ]}
        tabs={{
          items: TABS.map(({ id, label }) => ({
            id,
            label,
            count: counts.data?.[id] ?? 0,
          })),
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            setFilters({});
            setTicked([]);
            navigation.replace({ view: "dues", tab: id as DuesTab });
          },
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: isRecurring ? "Ad" : say("Cari, ödeme ya da belge no"),
        }}
        onOpenFilter={() => setOpen({ kind: "filter" })}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={shown === 0}
        isFiltered={settled !== "" || isFiltering(filters)}
        onClearFilter={() => {
          setSearch("");
          narrow({});
        }}
        empty={{
          title: empty,
          description: isRecurring
            ? "Kira, muhasebe ücreti, aylık bakım gibi her dönem yinelenenleri bir kez yazın; günü gelince kendiliğinden hazırlanır."
            : "Vadeli faturalar, borçlar ve planlı ödemeler gününe göre burada listelenir.",
          ...(isRecurring ? { action: add } : {}),
        }}
        footer={{
          count: countText(list.data, isRecurring ? "kayıt" : lower("due")),
          hint: <MoreRows list={list} />,
        }}
        testId="dues"
      >
        {isRecurring ? (
          <DataTable<RecurringRow>
            label="Tekrarlayanlar"
            rows={recurring.data?.rows ?? []}
            getRowKey={(row) => row.id}
            onRowActivate={(row) => setOpen({ kind: "record", row })}
            columns={filledColumns(
              recurring.data?.rows ?? [],
              ["account_name", "place_name", "next_on"],
              recurringColumns
            )}
          />
        ) : (
          <DataTable<DueRow>
            label={term("due.plural")}
            rows={dues.data?.rows ?? []}
            getRowKey={(row) => row.id}
            onRowActivate={openSource}
            columns={closedColumns("final", shownColumns)}
            {...(letters.length === 0
              ? {}
              : {
                  bulkBar: (
                    <>
                      <span>{`${String(letters.length)} ${lower("account")} seçildi`}</span>
                      <WriteButton
                        isWrite={false}
                        type="button"
                        variant={UIVariant.SECONDARY}
                        onClick={() =>
                          printMerged(
                            letters.map((record) => ({
                              output: OUTPUT.lateness,
                              record,
                            }))
                          )
                        }
                      >
                        Gecikme mektubu yazdır
                      </WriteButton>
                    </>
                  ),
                })}
          />
        )}
      </ListPage>
      {open?.kind === "collect" ? (
        <CollectDialog onClose={close} onSaved={reload} />
      ) : null}
      {paidFor !== null && paidFor.account === null ? (
        <PlannedPaymentDialog due={paidFor} onClose={close} onSaved={reload} />
      ) : null}
      {paidFor !== null && !account.isLoading ? (
        <UnreadDialog
          title={paidFor.direction === "receivable" ? "Tahsil et" : "Ödeme yap"}
          reads={[account]}
          onClose={close}
        />
      ) : null}
      {paidFor !== null && account.data?.id === paidFor.account ? (
        <PaymentDialog
          way={paidFor.direction === "receivable" ? "in" : "out"}
          account={account.data}
          {...(paidFor.document !== null
            ? {
                document: {
                  id: paidFor.document,
                  number: paidFor.reference,
                  open: paidFor.open_amount,
                },
              }
            : {})}
          onClose={close}
          onSaved={reload}
        />
      ) : null}
      {open?.kind === "postpone" ? (
        <PostponeDialog due={open.due} onClose={close} onSaved={reload} />
      ) : null}
      {open?.kind === "skip" ? (
        <ConfirmDialog
          isOpen
          kind="destructive"
          onClose={close}
          title={`${open.due.name} listeden kalksın mı?`}
          confirmLabel="Kaldır"
          description={`${formatDate(open.due.original_date)} günlü ödeme kaldırılır ve yeniden yazılmaz. Sonraki günler sürer.`}
          onConfirm={async () => {
            if (
              await act(
                "schedules.planned.skip",
                { id: open.due.id },
                "Planlı ödeme kaldırıldı."
              )
            )
              saved();
          }}
        />
      ) : null}
      {open?.kind === "remove" ? (
        <ConfirmDialog
          isOpen
          kind="destructive"
          onClose={close}
          title={`${open.row.name} silinsin mi?`}
          confirmLabel="Sil"
          description="Bundan sonraki günler yazılmaz; yazılmış olanlar yerinde kalır."
          onConfirm={async () => {
            if (
              await act(
                "schedules.recurring:remove",
                { id: open.row.id, version: open.row.version },
                `${open.row.name} silindi.`
              )
            )
              saved();
          }}
        />
      ) : null}
      {open?.kind === "record" ? (
        <ProgramRecordDialog
          record="recurring"
          title={open.row === null ? add.label : open.row.name}
          fields={RECURRING_FIELDS}
          more={["vat_rate", "note"]}
          {...(companyRate === null
            ? {}
            : {
                hints: {
                  vat_rate: `Boş bırakılırsa faturaya ${formatPct(companyRate as never)} yazılır, giderde KDV ayrılmaz.`,
                },
              })}
          initial={{ start: today }}
          row={open.row}
          onClose={close}
          onSaved={(row, isNew) => {
            saved();
            // Its first day may be today: it is written without waiting for the night.
            if (isNew && row["state"] === "stuck")
              void runNow(row.id, row["name"] as string);
          }}
        />
      ) : null}
      {open?.kind === "filter" && definition !== undefined ? (
        <FilterDialog
          definition={definition}
          only={
            isRecurring
              ? ["kind", "state"]
              : tab === "week"
                ? ["direction", "kind", "account"]
                : ["direction", "kind", "account", "date"]
          }
          values={filters}
          onClose={close}
          onApply={(next) => {
            narrow(next);
            close();
          }}
        />
      ) : null}
    </>
  );
};

export { DuesPage };
