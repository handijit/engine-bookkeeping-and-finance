import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  PatternState,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  Alert,
  ChipGroup,
  ConfirmDialog,
  DataTable,
  EmptyState,
  formatDate,
  FormGrid,
  FormGridItem,
  ReadOnlyValue,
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
} from "../kit";
import type { Route } from "../routes";
import { IgnoreDialog, MatchDialog, UnmatchDialog } from "./StatementDialogs";
import type { Offer, StatementRow } from "./StatementDialogs";
import { closedColumns } from "./cells";

type State = {
  readonly counts: {
    readonly waiting: number;
    readonly partial: number;
    readonly matched: number;
    readonly ignored: number;
  };
  readonly until: string | null;
  readonly bank: number | null;
  readonly books: number | null;
  readonly difference: number | null;
};

type View = "waiting" | "matched" | "ignored";
const STATES: Readonly<Record<View, readonly StatementRow["state"][]>> = {
  waiting: ["waiting", "partial"],
  matched: ["matched"],
  ignored: ["ignored"],
};
const NOTHING: Readonly<Record<View, string>> = {
  waiting: "Bekleyen ekstre satırı yok.",
  matched: "Henüz eşleşen satır yok.",
  ignored: "Yok sayılan satır yok.",
};

type Open = {
  readonly kind: "match" | "unmatch" | "ignore";
  readonly line: StatementRow;
};

type StatementMatchingProps = {
  readonly account: {
    readonly id: string;
    readonly currency: string;
    readonly is_active: boolean;
  };
  /** Money was written or taken back: the page's own numbers are read again. */
  readonly onChanged: () => void;
};

/** Ekstre eşleştirme: the bank's lines, what each is thought to be, and one press to say so. */
const StatementMatching: FC<StatementMatchingProps> = ({
  account,
  onChanged,
}) => {
  const { call, say } = useBooks();
  const act = useAct();
  const navigation = useNavigation<Route>();
  const [view, setView] = useState<View>("waiting");
  const [open, setOpen] = useState<Open | null>(null);
  const [isConfirming, setConfirming] = useState(false);
  const [isAsking, setAsking] = useState(false);
  const [revision, reload] = useRevision();
  const state = useLoad(
    () => call<State>("reconciliation.state", { account: account.id }),
    [account.id, revision]
  );
  const offers = useLoad(
    () =>
      call<readonly Offer[]>("reconciliation.suggest", { account: account.id }),
    [account.id, revision]
  );
  const list = useList<StatementRow>(
    "reconciliation.line:list",
    { filters: { account: [account.id], state: STATES[view] } },
    revision
  );
  const { data } = state;
  if (data === null)
    return (
      <PatternState
        isLoading={state.isLoading}
        error={state.error}
        onRetry={state.reload}
        isEmpty={false}
        empty={{ title: NOTHING.waiting }}
      >
        {null}
      </PatternState>
    );
  const { bank, books, counts, difference, until } = data;
  const offerOf = new Map(
    (offers.data ?? []).map((offer) => [offer.line, offer])
  );
  // A foreign line asks its rate in the dialog, unless its money is written already.
  const isReady = ({ target }: Offer): boolean =>
    account.currency === "TRY" || target.kind === "movement";
  const ready = (offers.data ?? []).filter(isReady);
  const sure = ready.filter(({ isSure }) => isSure);
  const guesses = ready.length - sure.length;
  const saved = (): void => {
    reload();
    onChanged();
  };
  const confirm = async (chosen: readonly Offer[]): Promise<void> => {
    setConfirming(true);
    if (
      await act(
        "reconciliation.match",
        { items: chosen.map(({ line, target }) => ({ line, target })) },
        chosen.length === 1
          ? `${chosen[0]?.label ?? ""}: eşleşti.`
          : `${String(chosen.length)} satır eşleşti.`
      )
    )
      saved();
    setConfirming(false);
  };
  const load = (
    <WriteButton
      type="button"
      variant={UIVariant.SECONDARY}
      size={UISize.SMALL}
      onClick={() =>
        navigation.navigate({ view: "statement-import", account: account.id })
      }
    >
      Ekstre yükle
    </WriteButton>
  );
  if (counts.waiting + counts.partial + counts.matched + counts.ignored === 0)
    return (
      <ContentCard>
        <EmptyState
          title="Henüz ekstre yok."
          description={say(
            "Bankanızın internet şubesinden indirdiğiniz Excel ya da CSV ekstresini yükleyin; program satırları cari ve faturalarınızla eşleştirmeyi önerir."
          )}
          action={load}
        />
      </ContentCard>
    );
  const rows = list.data?.rows ?? [];
  const columns: DataTableColumn<StatementRow>[] = [
    { key: "date", label: "Tarih", render: (row) => formatDate(row.date) },
    {
      key: "description",
      label: "Ekstre açıklaması",
      isWrapped: true,
      isAlwaysVisible: true,
      render: (row) =>
        [row.counterparty, row.description].filter(Boolean).join(" · ") || "–",
    },
    {
      key: "in",
      label: "Giren",
      isMoney: true,
      isAlwaysVisible: true,
      render: (row) =>
        moneyText(row.amount > 0 ? row.amount : null, row.currency),
    },
    {
      key: "out",
      label: "Çıkan",
      isMoney: true,
      isAlwaysVisible: true,
      render: (row) =>
        moneyText(row.amount < 0 ? -row.amount : null, row.currency),
    },
    ...(view === "matched"
      ? []
      : [
          view === "waiting"
            ? {
                key: "offer",
                label: "Öneri",
                render: (row: StatementRow) =>
                  offerOf.get(row.id)?.label ?? "–",
              }
            : {
                key: "reason",
                label: "Neden",
                isWrapped: true,
                render: (row: StatementRow) => row.ignore_reason || "–",
              },
        ]),
    {
      key: "actions",
      srLabel: "İşlemler",
      align: "end",
      isAlwaysVisible: true,
      render: (row) => {
        const offer = offerOf.get(row.id);
        if (view === "matched")
          return (
            <WriteButton
              type="button"
              variant={UIVariant.GHOST}
              size={UISize.SMALL}
              onClick={() => setOpen({ kind: "unmatch", line: row })}
            >
              Eşleşmeyi kaldır
            </WriteButton>
          );
        if (view === "ignored")
          return (
            <WriteButton
              type="button"
              variant={UIVariant.GHOST}
              size={UISize.SMALL}
              onClick={() =>
                act(
                  "reconciliation.restore",
                  { line: row.id, version: row.version },
                  "Ekstre satırı yeniden bekliyor."
                ).then(reload)
              }
            >
              Geri al
            </WriteButton>
          );
        return (
          <>
            {offer !== undefined && isReady(offer) ? (
              <WriteButton
                type="button"
                variant={UIVariant.GHOST}
                size={UISize.SMALL}
                disabled={isConfirming || offers.isLoading}
                onClick={() => confirm([offer])}
              >
                Onayla
              </WriteButton>
            ) : null}
            <WriteButton
              type="button"
              variant={UIVariant.GHOST}
              size={UISize.SMALL}
              onClick={() => setOpen({ kind: "match", line: row })}
            >
              {offer !== undefined && isReady(offer) ? "Değiştir" : "Eşleştir"}
            </WriteButton>
            <WriteButton
              type="button"
              variant={UIVariant.GHOST}
              size={UISize.SMALL}
              onClick={() => setOpen({ kind: "ignore", line: row })}
            >
              Yok say
            </WriteButton>
          </>
        );
      },
    },
  ];
  const offered = open === null ? undefined : offerOf.get(open.line.id);
  const dialog =
    open === null
      ? null
      : {
          line: open.line,
          onClose: () => setOpen(null),
          onSaved: saved,
        };
  return (
    <>
      {until === null || bank === null ? null : (
        <ContentCard title={`${formatDate(until)} bakiyesi`}>
          <FormGrid>
            <FormGridItem span={4}>
              <ReadOnlyValue
                label="Ekstrede"
                value={moneyText(bank, account.currency)}
              />
            </FormGridItem>
            <FormGridItem span={4}>
              <ReadOnlyValue
                label="Programda"
                value={moneyText(books, account.currency)}
              />
            </FormGridItem>
            <FormGridItem span={4}>
              <ReadOnlyValue
                label="Fark"
                value={
                  difference === 0
                    ? "Yok, bakiyeler aynı"
                    : moneyText(difference, account.currency)
                }
              />
            </FormGridItem>
          </FormGrid>
        </ContentCard>
      )}
      <TableCard
        title="Ekstre satırları"
        toolbar={
          <>
            <ChipGroup<View>
              label="Satırların durumu"
              value={view}
              onChange={(next) => setView(next ?? "waiting")}
              options={[
                {
                  value: "waiting",
                  label: `Bekleyen (${String(counts.waiting + counts.partial)})`,
                },
                {
                  value: "matched",
                  label: `Eşleşen (${String(counts.matched)})`,
                },
                {
                  value: "ignored",
                  label: `Yok sayılan (${String(counts.ignored)})`,
                },
              ]}
            />
            {view === "waiting" && sure.length > 0 ? (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.SMALL}
                disabled={isConfirming || offers.isLoading}
                onClick={() => confirm(sure)}
              >
                {`Kesin önerileri onayla (${String(sure.length)})`}
              </WriteButton>
            ) : null}
            {view === "waiting" && guesses > 0 ? (
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.SMALL}
                disabled={isConfirming || offers.isLoading}
                onClick={() => setAsking(true)}
              >
                {`Hepsini onayla (${String(ready.length)})`}
              </WriteButton>
            ) : null}
            {account.is_active ? load : null}
          </>
        }
        footer={
          <>
            {countText(list.data, "satır")}
            <MoreRows list={list} />
          </>
        }
        testId="statement-lines"
      >
        {offers.error === null ? null : (
          <Alert tone="warning">{`Öneriler okunamadı. ${offers.error}`}</Alert>
        )}
        {rows.length === 0 && !list.isLoading && list.error === null ? (
          <EmptyState title={NOTHING[view]} />
        ) : (
          <DataTable<StatementRow>
            label="Ekstre satırları"
            rows={rows}
            isLoading={list.isLoading && list.data === null}
            error={list.error}
            getRowKey={(row) => row.id}
            columns={closedColumns("log", columns)}
          />
        )}
      </TableCard>
      <ConfirmDialog
        isOpen={isAsking}
        onClose={() => setAsking(false)}
        kind="neutral"
        title={`${String(ready.length)} önerinin hepsi onaylansın mı?`}
        description={say(
          `${String(guesses)} öneri kesin değil: carisi yalnız açıklamadan ya da tutardan tahmin edildi. Listede gözden geçirdiyseniz onaylayın; yanlış çıkan satırın eşleşmesini sonra kaldırabilirsiniz.`
        )}
        confirmLabel="Hepsini onayla"
        onConfirm={async () => {
          setAsking(false);
          await confirm(ready);
        }}
      />
      {dialog !== null && open?.kind === "match" ? (
        <MatchDialog
          {...dialog}
          {...(offered === undefined ? {} : { offer: offered })}
        />
      ) : null}
      {dialog !== null && open?.kind === "unmatch" ? (
        <UnmatchDialog {...dialog} />
      ) : null}
      {dialog !== null && open?.kind === "ignore" ? (
        <IgnoreDialog {...dialog} />
      ) : null}
    </>
  );
};

export { StatementMatching };
