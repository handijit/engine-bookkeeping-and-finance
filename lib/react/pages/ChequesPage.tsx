import {
  ListPage,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { useLoad } from "@handijitcom/app-kit/program-react";
import type {
  ChequeDirection,
  ChequeStatus,
} from "@handijitcom/domain-treasury";
import { DISHONOURED } from "@handijitcom/engine-bookkeeping-and-finance";
import { DataTable, UISize, UIVariant } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import {
  countText,
  MoreRows,
  useBooks,
  useList,
  useRevision,
  useSettled,
} from "../kit";
import type { Page } from "../kit";
import { ChequeEntryDialog, ChequeMoveDialog } from "../parts/ChequeDialogs";
import { chequeColumns, MOVES, nextOf } from "../parts/cheques";
import type { ChequeRow } from "../parts/cheques";
import { FilterDialog, isFiltering } from "../parts/FilterDialog";
import type { Filters } from "../parts/FilterDialog";
import type { ChequesTab, Route } from "../routes";

const TABS: readonly {
  readonly id: ChequesTab;
  readonly label: string;
  readonly filters: Filters;
  /** The filters the tab does not answer itself. */
  readonly asks: readonly string[];
  readonly empty: string;
  /** The columns the tab does without. */
  readonly hides: readonly string[];
}[] = [
  {
    id: "portfolio",
    label: "Portföyde",
    filters: { status: ["in_portfolio", "endorsement_returned"] },
    asks: ["kind", "date", "account"],
    empty: "Portföyde çek ya da senet yok.",
    hides: ["place", "status"],
  },
  {
    id: "collection",
    label: "Tahsilde",
    filters: { status: ["sent_for_collection", "pledged"] },
    asks: ["kind", "date", "account"],
    empty: "Bankada çek ya da senet yok.",
    hides: [],
  },
  {
    id: "issued",
    label: "Verilen",
    filters: { direction: ["issued"] },
    asks: ["status", "kind", "date", "account"],
    empty: "Verdiğiniz çek ya da senet yok.",
    hides: ["place"],
  },
  {
    id: "dishonoured",
    label: "Karşılıksız",
    filters: { status: [...DISHONOURED] },
    asks: ["direction", "kind", "date", "account"],
    empty: "Karşılıksız çek ya da senet yok.",
    hides: ["place"],
  },
  {
    id: "all",
    label: "Tümü",
    filters: {},
    asks: ["status", "direction", "kind", "date", "account"],
    empty: "Henüz çek ya da senet yok.",
    hides: ["bank"],
  },
];

type Open =
  | { readonly kind: "entry"; readonly direction: ChequeDirection }
  | {
      readonly kind: "move";
      readonly cheque: ChequeRow;
      readonly to: ChequeStatus;
    }
  | { readonly kind: "filter" };

/** Çek ve senet (ListPage): where each one is, and its next step on its row. */
const ChequesPage: FC<{ readonly tab?: ChequesTab }> = ({
  tab = "portfolio",
}) => {
  const { call, recordOf, say, term } = useBooks();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const settled = useSettled(search).trim();
  const [filters, setFilters] = useState<Filters>({});
  const [open, setOpen] = useState<Open | null>(null);
  const [revision, reload] = useRevision();
  const {
    asks,
    empty,
    filters: own,
    hides,
  } = TABS.find(({ id }) => id === tab) as (typeof TABS)[number];
  const counts = useLoad(async () => {
    const totals = await Promise.all(
      TABS.map(({ filters: of }) =>
        call<Page<unknown>>("cheques.cheque:list", { filters: of, limit: 1 })
      )
    );
    return totals.map(({ total }) => total);
  }, [revision]);
  const list = useList<ChequeRow>(
    "cheques.cheque:list",
    {
      ...(settled === "" ? {} : { search: settled }),
      filters: { ...filters, ...own },
    },
    revision
  );
  const rows = list.data?.rows ?? [];
  const close = (): void => setOpen(null);
  const move = (cheque: ChequeRow, to: ChequeStatus): void =>
    setOpen({ kind: "move", cheque, to });
  const add = {
    label: `Çek ya da senet ${tab === "issued" ? "ver" : "al"}`,
    isWrite: true,
    onClick: () =>
      setOpen({
        kind: "entry",
        direction: tab === "issued" ? "issued" : "received",
      }),
  };
  const definition = recordOf("cheque");
  return (
    <>
      <ListPage
        title={term("cheque.plural")}
        primaryAction={add}
        moreActions={[
          {
            id: "other-way",
            label: `Çek ya da senet ${tab === "issued" ? "al" : "ver"}`,
            isWrite: true,
            onSelect: () =>
              setOpen({
                kind: "entry",
                direction: tab === "issued" ? "received" : "issued",
              }),
          },
          {
            id: "bordro",
            label: "Bordro hazırla",
            isWrite: true,
            onSelect: () => navigation.navigate({ view: "cheque-bordro" }),
          },
          {
            id: "report",
            label: "Çek ve senet portföyü raporu",
            onSelect: () =>
              navigation.navigate({ view: "report", id: "cheques.portfolio" }),
          },
        ]}
        tabs={{
          items: TABS.map(({ id, label }, index) => ({
            id,
            label,
            count: counts.data?.[index] ?? 0,
          })),
          activeId: tab,
          onChange: (id) => {
            setSearch("");
            setFilters({});
            navigation.replace({ view: "cheques", tab: id as ChequesTab });
          },
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: say("Evrak no, cari, keşideci ya da banka"),
        }}
        onOpenFilter={() => setOpen({ kind: "filter" })}
        isLoading={list.isLoading && list.data === null}
        error={list.error}
        onRetry={list.reload}
        isEmpty={rows.length === 0}
        isFiltered={settled !== "" || isFiltering(filters)}
        onClearFilter={() => {
          setSearch("");
          setFilters({});
        }}
        empty={{
          title: empty,
          description: say(
            "Aldığınız ve verdiğiniz çek ve senetler cariye işlenir; vadesi, yeri ve durumu burada izlenir."
          ),
          ...(tab === "dishonoured" ? {} : { action: add }),
        }}
        footer={{
          count: countText(rows.length, list.data?.total ?? 0, "evrak"),
          hint: <MoreRows list={list} />,
        }}
        testId="cheques"
      >
        <DataTable<ChequeRow>
          label={term("cheque.plural")}
          rows={rows}
          getRowKey={(row) => row.id}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "cheque", id })
          }
          columns={[
            ...chequeColumns(term("account"), hides),
            {
              key: "actions",
              srLabel: "İşlemler",
              align: "end",
              isAlwaysVisible: true,
              render: (row) => {
                const next = nextOf(row);
                return (
                  <>
                    {next === undefined ? null : (
                      <WriteButton
                        type="button"
                        variant={UIVariant.GHOST}
                        size={UISize.SMALL}
                        onClick={() => move(row, next)}
                      >
                        {say(MOVES[next])}
                      </WriteButton>
                    )}
                    {row.status === "sent_for_collection" ||
                    row.status === "pledged" ? (
                      <WriteButton
                        type="button"
                        variant={UIVariant.GHOST}
                        size={UISize.SMALL}
                        onClick={() => move(row, "bounced")}
                      >
                        Karşılıksız
                      </WriteButton>
                    ) : null}
                  </>
                );
              },
            },
          ]}
        />
      </ListPage>
      {open?.kind === "entry" ? (
        <ChequeEntryDialog
          direction={open.direction}
          onClose={close}
          onSaved={reload}
        />
      ) : null}
      {open?.kind === "move" ? (
        <ChequeMoveDialog
          cheque={open.cheque}
          to={open.to}
          onClose={close}
          onSaved={reload}
        />
      ) : null}
      {open?.kind === "filter" && definition !== undefined ? (
        <FilterDialog
          definition={definition}
          only={[...asks]}
          values={filters}
          onClose={close}
          onApply={(next) => {
            setFilters(next);
            close();
          }}
        />
      ) : null}
    </>
  );
};

export { ChequesPage };
