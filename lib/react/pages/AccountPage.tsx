import { formatRate } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  useLoad,
  useProgramRecordCells,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  LeaveQuestion,
  RecordPage,
  TableCard,
  useLanding,
  useNavigation,
  useReadOnly,
  WriteButton,
  WriteFormDialog,
  useAccountStatus,
} from "@handijitcom/app-kit/react";
import type { RecordTab } from "@handijitcom/app-kit/react";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import {
  agingBucketLabels,
  dueRuleLabel,
  movementKindLabel,
} from "@handijitcom/domain-party";
import {
  ACCOUNT_KINDS,
  CHEQUE_TARGET,
  OUTPUT,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { currencyLabelOf } from "@handijitcom/tr-codes";
import {
  Badge,
  ConfirmDialog,
  DataTable,
  EmptyState,
  formatDate,
  FormGrid,
  FormGridItem,
  formatPhone,
  ReadOnlyValue,
  RecordLink,
  StatusBadge,
  textCell,
  UISize,
  UIVariant,
  useDraftRows,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC, ReactNode } from "react";

import {
  balanceText,
  moneyText,
  MoreRows,
  useAct,
  useAttachmentApi,
  useBooks,
  useList,
  useRevision,
} from "../kit";
import type { Page } from "../kit";
import { EditAccountDialog } from "../parts/AccountDialog";
import { HandDebtDialog } from "../parts/HandDebtDialog";
import type { AccountRow } from "../parts/AccountField";
import { ChequeEntryDialog } from "../parts/ChequeDialogs";
import { chequeColumns } from "../parts/cheques";
import type { ChequeRow } from "../parts/cheques";
import { TYPE_ACTIONS, useDocumentColumns } from "../parts/documents";
import type { DocumentRow } from "../parts/documents";
import { LateChargeDialog } from "../parts/LateChargeDialog";
import { LetterCard, LetterDialog } from "../parts/LetterCard";
import { MergeDialog } from "../parts/MergeDialog";
import { MovementDialog } from "../parts/MovementDialog";
import { NotesTab } from "../parts/NotesTab";
import { PaymentDialog } from "../parts/PaymentDialog";
import { StatementCard } from "../parts/StatementCard";
import type { StatementLine } from "../parts/StatementCard";
import { UnreadDialog } from "../parts/UnreadDialog";
import type { Route } from "../routes";
import { closedColumns, useNewRow } from "../parts/cells";

type Account = AccountRow &
  Readonly<Record<string, unknown>> & {
    readonly status: string;
    readonly tax_profile: string | null;
    readonly tax_number: string | null;
    readonly tax_office: string | null;
    readonly address: string | null;
    readonly district: string | null;
    readonly city: string | null;
    readonly e_invoice: boolean;
    readonly email: string | null;
    readonly contact_group: string | null;
    readonly tags: readonly string[];
    readonly credit_limit: number | null;
    readonly due_rule: string | null;
    readonly due_value: number | null;
  };
type Aged = {
  readonly notDue: number;
  readonly buckets: readonly number[];
  readonly total: number;
};
type State = {
  readonly today: string;
  readonly limits: readonly number[];
  readonly limit: number | null;
  readonly exceeded: boolean;
  /** The balance and the unpaid papers: what the limit is compared with. */
  readonly risk: number;
  readonly hasLateDebt: boolean;
  readonly currency: string;
  readonly balance: number;
  readonly dueDate: string | null;
  /** What is open of the debts past their day. */
  readonly overdueAmount: number;
  readonly receivable: Aged | null;
  readonly payable: Aged | null;
};
type Movement = {
  readonly id: string;
  readonly version: number;
  readonly date: string;
  readonly side: string;
  readonly amount: number;
  readonly description: string | null;
  readonly due_date: string | null;
  readonly rate: number | null;
  readonly currency: string;
  readonly open_amount: number;
  readonly source_type: string;
};
type Person = {
  readonly id: string;
  readonly version: number;
  readonly account: string;
  readonly name: string;
  readonly title: string | null;
  readonly phone: string | null;
  readonly email: string | null;
};

type Dialog =
  | "charge"
  | "movement"
  | "collect"
  | "pay"
  | "letter"
  | "merge"
  | "unmerge"
  | "remove"
  | "card"
  | "invoice"
  | "terms"
  | "opening"
  | "late-charge"
  | "cheque-in"
  | "cheque-out";

/** The line written by hand: the one a cari's own page takes back. */
const ENTRY = "bookkeeping.entry";
const OPENING = "opening";
/** The lines written by a document and by a till: each opens its own page. */
const DOCUMENT = "commercialdocument.document";
const CASH_MOVEMENT = "treasury.movement";
/** The page of what a statement's line is of. */
const LINE_VIEWS: ReadonlyMap<string, "cash-movement" | "cheque" | "document"> =
  new Map([
    [DOCUMENT, "document"],
    [CHEQUE_TARGET, "cheque"],
    [CASH_MOVEMENT, "cash-movement"],
  ]);

const kindOf = (kind: string): string =>
  ACCOUNT_KINDS.find(({ value }) => value === kind)?.label ?? "";
const PROFILES: Readonly<Record<string, string>> = {
  company: "Şirket",
  sole_proprietor: "Şahıs işletmesi",
  consumer: "Nihai tüketici",
  public: "Kamu kurumu",
};

const Value: FC<{ readonly label: string; readonly value: ReactNode }> = ({
  label,
  value,
}) => (
  <FormGridItem span={4}>
    <ReadOnlyValue label={label} value={value ?? "–"} />
  </FormGridItem>
);

type AgingCardProps = {
  readonly title: string;
  readonly aged: Aged;
  readonly limits: readonly number[];
  readonly currency: string;
};

/** What is owed, split by how late it is (Cariler > Kurallar: the columns' days). */
const AgingCard: FC<AgingCardProps> = ({ title, aged, limits, currency }) => (
  <TableCard title={title}>
    <DataTable<{ label: string; amount: number }>
      label={title}
      getRowKey={(row) => row.label}
      rows={[
        { label: "Vadesi gelmedi", amount: aged.notDue },
        ...agingBucketLabels(limits).map((label, index) => ({
          label,
          amount: aged.buckets[index] ?? 0,
        })),
      ]}
      columns={closedColumns("computed", [
        {
          key: "label",
          label: "Gecikme",
          isAlwaysVisible: true,
          render: (row) => row.label,
        },
        {
          key: "amount",
          label: "Tutar",
          isMoney: true,
          isAlwaysVisible: true,
          render: (row) =>
            row.amount === 0 ? "–" : moneyText(row.amount, currency),
        },
      ])}
    />
  </TableCard>
);

type LineDialogProps = {
  readonly line: string;
  readonly onClose: () => void;
  readonly onReversed: () => void;
};

/** One line of the notebook: what it says, and taking it back by the line that reverses it. */
const LineDialog: FC<LineDialogProps> = ({ line, onClose, onReversed }) => {
  const { call, say } = useBooks();
  const act = useAct();
  const readOnly = useReadOnly();
  const load = useLoad(
    () => call<Movement>("party.movement:get", line),
    [line]
  );
  const movement = load.data;
  const content =
    movement === null ? null : (
      <FormGrid>
        <Value label="Tarih" value={formatDate(movement.date)} />
        <Value
          label={movement.side === "debit" ? "Borç" : "Alacak"}
          value={moneyText(movement.amount, movement.currency)}
        />
        <Value
          label="Kalan"
          value={moneyText(movement.open_amount, movement.currency)}
        />
        <Value
          label="Vade"
          value={
            movement.due_date === null ? "–" : formatDate(movement.due_date)
          }
        />
        {movement.currency === "TRY" ? null : (
          <Value label="Kur" value={formatRate(movement.rate as never)} />
        )}
        <FormGridItem span={12}>
          <ReadOnlyValue label="Açıklama" value={movement.description ?? "–"} />
        </FormGridItem>
      </FormGrid>
    );
  if (load.error !== null)
    return (
      <UnreadDialog
        title={say("Cari hareketi")}
        reads={[load]}
        onClose={onClose}
      />
    );
  // Read-only, the line is still looked at; its button is greyed and says why.
  if (readOnly !== null)
    return (
      <WriteFormDialog
        isOpen
        onClose={onClose}
        title={say("Cari hareketi")}
        submitLabel="Hareketi sil"
        onSubmit={onClose}
        reads={[load]}
      >
        {content}
      </WriteFormDialog>
    );
  return (
    <ConfirmDialog
      isOpen
      kind="destructive"
      onClose={onClose}
      title={say("Cari hareketi")}
      confirmLabel="Hareketi sil"
      cancelLabel="Kapat"
      description="Borç yeniden hesaplanır. Önceki bir günün hareketi hesap dökümünde iptaliyle birlikte durur."
      onConfirm={async () => {
        if (movement === null) return;
        if (
          await act(
            "party.movement:remove",
            { id: movement.id, version: movement.version },
            "Hareket silindi."
          )
        )
          onReversed();
      }}
    >
      {content}
    </ConfirmDialog>
  );
};

type PeopleCardProps = {
  readonly account: string;
};

/** Yetkililer: whom to call at a firm; a new one is typed in the table. */
const PeopleCard: FC<PeopleCardProps> = ({ account }) => {
  const act = useAct();
  const [round, reload] = useRevision();
  const [editing, setEditing] = useState<Person | null>(null);
  const list = useList<Person>(
    "party.person:list",
    { filters: { account: [account] } },
    round
  );
  const cells = useProgramRecordCells<Person>("contact_person", {
    onChanged: reload,
  });
  const add = useNewRow("contact_person");
  const drafts = useDraftRows<Person>({
    blank: () => ({
      id: "",
      version: 0,
      account,
      name: "",
      title: null,
      phone: null,
      email: null,
    }),
    missing: ({ name }) => (name === "" ? "Ad soyadı yazın." : null),
    onSave: async (row) => {
      const problem = await add(row);
      if (problem === null) reload();
      return problem;
    },
  });
  const rows = list.data?.rows ?? [];
  return (
    <TableCard
      title="Yetkililer"
      toolbar={
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          onClick={drafts.add}
        >
          Yetkili ekle
        </WriteButton>
      }
    >
      <LeaveQuestion isDirty={drafts.hasUnsaved} />
      {rows.length === 0 && drafts.items.length === 0 && !list.isLoading ? (
        <EmptyState
          title="Yetkili yok."
          description="Firmada kiminle görüştüğünüzü telefonuyla ekleyin."
        />
      ) : (
        <DataTable<Person>
          label="Yetkililer"
          rows={rows}
          draftRows={drafts}
          isLoading={list.isLoading && list.data === null}
          error={list.error}
          getRowKey={(row) => row.id}
          onRowActivate={setEditing}
          columns={[
            {
              key: "name",
              label: "Ad soyad",
              isAlwaysVisible: true,
              render: (row) => (
                <RecordLink onOpen={() => setEditing(row)}>
                  {row.name}
                </RecordLink>
              ),
              // Typed in a new row; one kept already is a link that opens the person.
              edit: textCell<Person>({
                value: ({ name }) => name,
                canEdit: ({ id }) => id === "",
                onSave: () => null,
                set: (row, name) => ({ ...row, name }),
              }),
            },
            {
              key: "title",
              label: "Görevi",
              ...cells("title"),
              render: (row) => row.title ?? "–",
            },
            {
              key: "phone",
              label: "Telefon",
              ...cells("phone"),
              render: (row) =>
                row.phone === null ? "–" : formatPhone(row.phone),
            },
            {
              key: "email",
              label: "E-posta",
              ...cells("email"),
              render: (row) => row.email ?? "–",
            },
            {
              key: "remove",
              srLabel: "İşlemler",
              align: "end",
              isAlwaysVisible: true,
              render: (row) => (
                <WriteButton
                  type="button"
                  variant={UIVariant.GHOST}
                  size={UISize.SMALL}
                  onClick={() =>
                    act(
                      "party.person:remove",
                      { id: row.id, version: row.version },
                      "Yetkili silindi."
                    ).then(reload)
                  }
                >
                  Sil
                </WriteButton>
              ),
            },
          ]}
        />
      )}
      {editing === null ? null : (
        <ProgramRecordDialog
          record="contact_person"
          title={editing.name}
          fields={["name", "title", "phone", "email"]}
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </TableCard>
  );
};

/** A cari's own invoices and dispatches, the newest first. */
const DocumentsCard: FC<{
  readonly account: string;
  readonly revision: number;
}> = ({ account, revision }) => {
  const { say, term } = useBooks();
  const navigation = useNavigation<Route>();
  const list = useList<DocumentRow>(
    "billing.document:list",
    { filters: { account: [account] } },
    revision
  );
  const rows = list.data?.rows ?? [];
  const columns = useDocumentColumns(null, rows, list.reload);
  const title = term("document.plural");
  return (
    <TableCard title={title}>
      {rows.length === 0 && !list.isLoading ? (
        <EmptyState
          title="Henüz belge yok."
          description={say(
            "Bu cariye kestiğiniz ve ondan aldığınız belgeler burada listelenir."
          )}
        />
      ) : (
        <DataTable<DocumentRow>
          label={title}
          rows={rows}
          isLoading={list.isLoading && list.data === null}
          error={list.error}
          getRowKey={(row) => row.id}
          onRowActivate={({ id, state }) =>
            navigation.navigate({
              view: state === "draft" ? "document-edit" : "document",
              id,
            })
          }
          columns={columns}
        />
      )}
      <MoreRows list={list} />
    </TableCard>
  );
};

/** Çek ve senet: what was taken from the cari and given to it. */
const ChequesCard: FC<{
  readonly account: string;
  readonly revision: number;
}> = ({ account, revision }) => {
  const { say, term } = useBooks();
  const navigation = useNavigation<Route>();
  const list = useList<ChequeRow>(
    "cheques.cheque:list",
    { filters: { account: [account] } },
    revision
  );
  const rows = list.data?.rows ?? [];
  const title = term("cheque.plural");
  return (
    <TableCard title={title}>
      {rows.length === 0 && !list.isLoading ? (
        <EmptyState
          title="Henüz çek ya da senet yok."
          description={say(
            "Bu cariden aldığınız ve ona verdiğiniz evraklar burada listelenir."
          )}
        />
      ) : (
        <DataTable<ChequeRow>
          label={title}
          rows={rows}
          isLoading={list.isLoading && list.data === null}
          error={list.error}
          getRowKey={(row) => row.id}
          onRowActivate={({ id }) =>
            navigation.navigate({ view: "cheque", id })
          }
          columns={chequeColumns(null, rows)}
        />
      )}
      <MoreRows list={list} />
    </TableCard>
  );
};

const DOCUMENT_KINDS = [
  { value: "sozlesme", label: "Sözleşme" },
  { value: "mutabakat", label: "Mutabakat" },
  { value: "vergi-levhasi", label: "Vergi levhası" },
  { value: "imza-sirkuleri", label: "İmza sirküleri" },
  { value: "diger", label: "Diğer" },
];

/** The tabs a program adds to a cari's page (its plans, its guarantors). */
type CardSections = (account: {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
}) => readonly RecordTab[];

type AccountPageProps = {
  readonly id: string;
  readonly tab?: string;
  readonly sections?: CardSections | undefined;
};

/** A cari (RecordPage): what it owes and since when, its statement, promises, letters and files. */
const AccountPage: FC<AccountPageProps> = ({
  id,
  tab = "summary",
  sections,
}) => {
  const { call, has, lower, print, say, term } = useBooks();
  const act = useAct();
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const files = useAttachmentApi();
  const [revision, reload] = useRevision();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const [debt, setDebt] = useState<string | null>(null);
  const load = useLoad(async () => {
    const [account, state, merged] = await Promise.all([
      call<Account>("party.account:get", id),
      call<State>("party.account.state", { account: id }),
      call<{ id: string; name: string } | null>("party.duplicates.merged", {
        account: id,
      }),
    ]);
    const [groups, tags] = await Promise.all([
      call<Page<{ id: string; name: string }>>("party.group:list", {
        limit: 200,
      }),
      call<Page<{ id: string; name: string }>>("party.tag:list", {
        limit: 200,
      }),
    ]);
    return {
      account,
      state,
      merged,
      group: groups.rows.find((row) => row.id === account.contact_group)?.name,
      tags: tags.rows.filter((row) => account.tags.includes(row.id)),
    };
  }, [id, revision]);
  const account = load.data?.account ?? null;
  const state = load.data?.state ?? null;
  const merged = load.data?.merged ?? null;
  const status = useAccountStatus({
    balance: state?.balance ?? 0,
    currency: state?.currency ?? "TRY",
    dueDate: state?.dueDate ?? null,
    overdueAmount: state?.overdueAmount ?? 0,
    today: state?.today ?? "",
  });
  const close = (): void => setDialog(null);
  const saved = (): void => {
    close();
    reload();
  };
  const back = {
    label: term("account.plural"),
    onClick: () => navigation.navigate({ view: "accounts" }),
  };
  if (account === null || state === null)
    return (
      <RecordPage
        title={term("account")}
        back={back}
        tabs={[]}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
      />
    );
  const { balance, currency, exceeded, limit, limits, payable, receivable } =
    state;
  /** What a line of the statement opens; null when nothing stands behind it. */
  const openLine = ({
    document: source,
    documentId,
    debit,
    id: row,
    type,
  }: StatementLine): (() => void) | null => {
    const view = LINE_VIEWS.get(source);
    if (view !== undefined)
      return () => {
        navigation.navigate({ view, id: documentId });
      };
    if (source === ENTRY)
      return () => {
        // A debt lowered on a later day stands in the other column. One in another currency has its
        // rate: it is told by the line's own window.
        const isDebt = debit > 0 || type === movementKindLabel("charge");
        if (isDebt && currency === "TRY") setDebt(documentId);
        else setLine(row);
      };
    return source === OPENING
      ? () => {
          setDialog("opening");
        }
      : null;
  };
  const setStatus = (next: string, said: string): Promise<void> =>
    act(
      "party.account:save",
      { id, version: account.version, status: next },
      `${account.name} ${said}`
    ).then(reload);
  // Money is asked of who owes; to who is owed, or only sells to us, it is paid.
  const isPaid = balance < 0 || (balance === 0 && account.kind === "supplier");
  const address = [account.address, account.district, account.city]
    .filter(Boolean)
    .join(", ");
  return (
    <>
      <RecordPage
        title={account.name}
        status={status}
        meta={[
          account.code,
          kindOf(account.kind),
          account.phone === null ? null : formatPhone(account.phone),
          currency === "TRY"
            ? null
            : `Para birimi ${currencyLabelOf(currency)}`,
          account.status === "passive" ? "Pasif" : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        back={back}
        nextStep={
          has("billing")
            ? {
                label: isPaid ? "Ödeme yap" : "Tahsil et",
                onClick: () => setDialog(isPaid ? "pay" : "collect"),
                isWrite: true,
              }
            : {
                label: "Hızlı hareket",
                onClick: () => setDialog("movement"),
                isWrite: true,
              }
        }
        // The prints stand beside the step in this order: the statement is the first of them.
        // Its own tab prints the days chosen there.
        actions={[
          ...(tab === "statement"
            ? []
            : [
                {
                  id: "print",
                  label: "Hesap dökümünü yazdır",
                  onSelect: () =>
                    print({
                      output: OUTPUT.statement,
                      record: id,
                      params: {},
                    }),
                },
              ]),
          ...(has("billing")
            ? [
                {
                  id: "invoice-new",
                  label:
                    account.kind === "supplier"
                      ? TYPE_ACTIONS.purchase_invoice.create
                      : TYPE_ACTIONS.sales_invoice.create,
                  onSelect: () =>
                    navigation.navigate({
                      view: "document-edit",
                      type:
                        account.kind === "supplier"
                          ? "purchase_invoice"
                          : "sales_invoice",
                      account: id,
                    }),
                  isWrite: true,
                },
                {
                  id: "movement",
                  label: "Hızlı hareket",
                  onSelect: () => setDialog("movement"),
                  isWrite: true,
                },
                {
                  id: "other-way",
                  label: isPaid ? "Tahsil et" : "Ödeme yap",
                  onSelect: () => setDialog(isPaid ? "collect" : "pay"),
                  isWrite: true,
                },
              ]
            : []),
          ...(currency === "TRY"
            ? [
                {
                  id: "charge",
                  label: "Borç yaz",
                  onSelect: () => setDialog("charge"),
                  isWrite: true,
                },
              ]
            : []),
          ...(has("cheques")
            ? [
                {
                  id: "cheque-in",
                  label: "Çek ya da senet al",
                  onSelect: () => setDialog("cheque-in"),
                  isWrite: true,
                },
                {
                  id: "cheque-out",
                  label: "Çek ya da senet ver",
                  onSelect: () => setDialog("cheque-out"),
                  isWrite: true,
                },
              ]
            : []),
          {
            id: "letter",
            label: "Mutabakat mektubu",
            onSelect: () => setDialog("letter"),
            isWrite: true,
          },
          ...(has("schedules")
            ? [
                // The letter asks for a debt that is late; who owes nothing late gets none.
                ...(state.hasLateDebt
                  ? [
                      {
                        id: "lateness",
                        label: "Gecikme mektubu yazdır",
                        onSelect: () =>
                          print({ output: OUTPUT.lateness, record: id }),
                      },
                    ]
                  : []),
                {
                  id: "late-charge",
                  label: "Vade farkı faturası",
                  onSelect: () => setDialog("late-charge"),
                  isWrite: true,
                },
              ]
            : []),
          {
            id: "card",
            label: `${term("account")} bilgilerini yazdır`,
            onSelect: () => print({ output: OUTPUT.accountCard, record: id }),
          },
          {
            id: "edit",
            label: "Bilgileri düzenle",
            onSelect: () => setDialog("card"),
            isWrite: true,
          },
          {
            id: "invoice",
            label: "Fatura bilgileri",
            onSelect: () => setDialog("invoice"),
            isWrite: true,
          },
          {
            id: "terms",
            label: "Limit, vade ve grup",
            onSelect: () => setDialog("terms"),
            isWrite: true,
          },
          {
            id: "opening",
            label: "Önceki borç",
            onSelect: () => setDialog("opening"),
            isWrite: true,
          },
          {
            id: "merge",
            label: `Başka ${lower("account")} ile birleştir`,
            onSelect: () => setDialog("merge"),
            isWrite: true,
          },
          ...(merged === null
            ? []
            : [
                {
                  id: "unmerge",
                  label: "Birleştirmeyi geri al",
                  onSelect: () => setDialog("unmerge"),
                  isWrite: true,
                },
              ]),
          // One with a history is never removed: it is put away, and taken out again.
          account.status === "passive"
            ? {
                id: "active",
                label: "Yeniden kullan",
                onSelect: () => setStatus("active", "yeniden kullanımda."),
                isWrite: true,
              }
            : account.last_movement === null
              ? {
                  id: "remove",
                  label: "Sil",
                  onSelect: () => setDialog("remove"),
                  isWrite: true,
                }
              : {
                  id: "passive",
                  label: "Pasif yap",
                  onSelect: () => setStatus("passive", "pasif yapıldı."),
                  isWrite: true,
                },
        ]}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({ view: "account", id, tab: next })
        }
        error={load.error}
        onRetry={load.reload}
        testId="account"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                <ContentCard title="Güncel durum">
                  <FormGrid>
                    <Value
                      label="Güncel borç"
                      value={balanceText(balance, currency)}
                    />
                    <Value
                      label="En yakın vade"
                      value={
                        state.dueDate === null ? "–" : formatDate(state.dueDate)
                      }
                    />
                    <Value
                      label="Risk limiti"
                      value={
                        limit === null ? (
                          "Belirlenmedi"
                        ) : exceeded ? (
                          <StatusBadge tone="danger">
                            {`${moneyText(limit, currency)} aşıldı`}
                          </StatusBadge>
                        ) : (
                          moneyText(limit, currency)
                        )
                      }
                    />
                    {limit === null || state.risk === balance ? null : (
                      <Value
                        label="Limite sayılan"
                        value={`${moneyText(state.risk, currency)}: ${balanceText(balance, currency)}, ${moneyText(state.risk - balance, currency)} tahsil edilmemiş çek ve senet`}
                      />
                    )}
                  </FormGrid>
                </ContentCard>
                {receivable === null ? null : (
                  <AgingCard
                    title="Bize olan borcunun gecikmesi"
                    aged={receivable}
                    limits={limits}
                    currency={currency}
                  />
                )}
                {payable === null ? null : (
                  <AgingCard
                    title="Ona olan borcumuzun gecikmesi"
                    aged={payable}
                    limits={limits}
                    currency={currency}
                  />
                )}
                <ContentCard title="Bilgiler">
                  <FormGrid>
                    <Value
                      label="Telefon"
                      value={
                        account.phone === null
                          ? "–"
                          : formatPhone(account.phone)
                      }
                    />
                    <Value label="E-posta" value={account.email} />
                    <Value
                      label="Vergi profili"
                      value={PROFILES[account.tax_profile ?? ""]}
                    />
                    <Value
                      label="Vergi no / TC kimlik no"
                      value={account.tax_number}
                    />
                    <Value label="Vergi dairesi" value={account.tax_office} />
                    <Value
                      label="Fatura türü"
                      value={account.e_invoice ? "e-Fatura" : "e-Arşiv"}
                    />
                    <Value
                      label="Vade kuralı"
                      value={
                        account.due_rule === null
                          ? "–"
                          : dueRuleLabel({
                              kind: account.due_rule,
                              value: account.due_value ?? 0,
                            } as never)
                      }
                    />
                    <Value label="Grup" value={load.data?.group} />
                    {/* No new one is given: those of an older card are still read. */}
                    {(load.data?.tags ?? []).length === 0 ? null : (
                      <Value
                        label="Etiketler"
                        value={load.data?.tags.map((tag) => (
                          <Badge key={tag.id}>{tag.name}</Badge>
                        ))}
                      />
                    )}
                    <FormGridItem span={12}>
                      <ReadOnlyValue label="Adres" value={address || "–"} />
                    </FormGridItem>
                  </FormGrid>
                </ContentCard>
                <PeopleCard account={id} />
              </>
            ),
          },
          {
            id: "statement",
            label: "Hesap dökümü",
            frame: "cards",
            content: (
              <StatementCard
                account={{ id, currency }}
                revision={revision}
                onOpen={openLine}
              />
            ),
          },
          ...(has("billing")
            ? [
                {
                  id: "documents",
                  label: "Belgeler",
                  frame: "cards" as const,
                  content: <DocumentsCard account={id} revision={revision} />,
                },
              ]
            : []),
          ...(has("cheques")
            ? [
                {
                  id: "cheques",
                  label: term("cheque.plural"),
                  frame: "cards" as const,
                  content: <ChequesCard account={id} revision={revision} />,
                },
              ]
            : []),
          {
            id: "notes",
            label: "Notlar ve söz",
            frame: "cards",
            content: (
              <NotesTab
                account={account}
                revision={revision}
                onChanged={reload}
              />
            ),
          },
          {
            id: "letters",
            label: "Mutabakat",
            frame: "cards",
            content: (
              <LetterCard
                account={account}
                revision={revision}
                onWrite={() => setDialog("letter")}
              />
            ),
          },
          ...(sections?.(account) ?? []),
          ...(files === null || !has("attachments")
            ? []
            : [
                {
                  id: "files",
                  label: "Dosyalar",
                  content: (
                    <AttachmentPanel
                      api={files}
                      entity={{ type: "party.account", id }}
                      categories={DOCUMENT_KINDS}
                      title="Dosyalar"
                      hasOpenButton
                      isAddPrimary={false}
                      canAddWithoutFile={false}
                      today={state.today}
                    />
                  ),
                },
              ]),
        ]}
      />
      {dialog === "movement" ? (
        <MovementDialog account={account} onClose={close} onSaved={reload} />
      ) : null}
      {dialog === "collect" || dialog === "pay" ? (
        <PaymentDialog
          way={dialog === "collect" ? "in" : "out"}
          account={{ ...account, balance }}
          onClose={close}
          onSaved={reload}
        />
      ) : null}
      {dialog === "cheque-in" || dialog === "cheque-out" ? (
        <ChequeEntryDialog
          direction={dialog === "cheque-in" ? "received" : "issued"}
          account={account}
          onClose={close}
          onSaved={reload}
        />
      ) : null}
      {dialog === "letter" ? (
        <LetterDialog
          account={account}
          onClose={close}
          onSaved={() => {
            saved();
            land({ view: "account", id, tab: "letters" }, "replace");
          }}
        />
      ) : null}
      {dialog === "late-charge" ? (
        <LateChargeDialog account={account} onClose={close} />
      ) : null}
      {dialog === "merge" ? (
        <MergeDialog keep={account} onClose={close} onMerged={saved} />
      ) : null}
      {dialog === "card" ||
      dialog === "invoice" ||
      dialog === "terms" ||
      dialog === "opening" ? (
        <EditAccountDialog
          part={dialog}
          row={account}
          onClose={close}
          onSaved={saved}
        />
      ) : null}
      {dialog === "charge" || debt !== null ? (
        <HandDebtDialog
          owner={{ account: id }}
          name={account.name}
          debt={debt ?? undefined}
          onClose={() => {
            setDebt(null);
            close();
          }}
          onDone={() => {
            setDebt(null);
            saved();
          }}
        />
      ) : null}
      {line === null ? null : (
        <LineDialog
          line={line}
          onClose={() => setLine(null)}
          onReversed={() => {
            setLine(null);
            reload();
          }}
        />
      )}
      {merged === null ? null : (
        <ConfirmDialog
          isOpen={dialog === "unmerge"}
          onClose={close}
          title="Birleştirme geri alınsın mı?"
          description={`${merged.name} yeniden açılır; kendi hareketleri, belgeleri ve borcu ona döner.`}
          confirmLabel="Birleştirmeyi geri al"
          onConfirm={async () => {
            close();
            if (
              await act(
                "party.duplicates.unmerge",
                { merge: merged.id },
                `Birleştirme geri alındı, ${merged.name} yeniden açıldı.`
              )
            )
              reload();
          }}
        />
      )}
      <ConfirmDialog
        isOpen={dialog === "remove"}
        onClose={close}
        kind="destructive"
        title={`${account.name} silinsin mi?`}
        description={say(
          "Hareketi olan cari silinmez; artık kullanmıyorsanız durumunu Pasif yapın."
        )}
        confirmLabel={say("Cariyi sil")}
        onConfirm={async () => {
          close();
          if (
            await act(
              "party.account:remove",
              { id, version: account.version },
              `${account.name} silindi.`
            )
          )
            land({ view: "accounts" }, "replace");
        }}
      />
    </>
  );
};

export type { CardSections };
export { AccountPage };
