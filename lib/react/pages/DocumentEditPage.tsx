import { fieldError, todayIso } from "@handijitcom/app-kit";
import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import {
  RecordPage,
  useLeaveGuard,
  useLanding,
  useNavigation,
  useAcceptQuestion,
} from "@handijitcom/app-kit/react";
import {
  BUILT_IN_DOCUMENT_TYPES,
  cardlessVat,
  type CommercialDocument,
  type DocumentIssue,
  type DraftInput,
  type LineInput,
} from "@handijitcom/domain-commercial-document";
import type { Pct2 } from "@handijitcom/decimal";
import { CommercialDocumentEditor } from "@handijitcom/domain-commercial-document/react";
import {
  CURRENCY_OPTIONS,
  SUPPLIER_TYPES,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { DocumentType } from "@handijitcom/engine-bookkeeping-and-finance";
import {
  Checkbox,
  ConfirmDialog,
  DateField,
  Disclosure,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  PercentInput,
  PromptDialog,
  RateInput,
  Select,
  toast,
} from "@handijitcom/ui";
import { useRef, useState } from "react";
import type { FC, ReactElement } from "react";

import { useAct, useBooks } from "../kit";
import { NewAccountDialog } from "../parts/AccountDialog";
import { AccountField } from "../parts/AccountField";
import type { AccountRow } from "../parts/AccountField";
import {
  isDebt,
  isDispatch,
  stateOf,
  TYPE_ACTIONS,
  typeLabel,
} from "../parts/documents";
import { GoodsPicker } from "../parts/GoodsPicker";
import type { GoodsRow } from "../parts/GoodsPicker";
import type { Route } from "../routes";
import type { DocumentView } from "./DocumentPage";

type EditRoute = Extract<Route, { readonly view: "document-edit" }>;
/** A draft as the page holds it: what the editor edits, and the row it is kept as. */
type Draft = Omit<DraftInput, "lines" | "type"> & {
  readonly id: string | null;
  readonly version: number | null;
  readonly type: DocumentType;
  readonly lines: readonly LineInput[];
};
type Shipment = NonNullable<DraftInput["shipment"]>;
type Start = {
  readonly dueDate: string | null;
  readonly currency: string;
  readonly pricesIncludeVat: boolean;
  readonly vatRate: number;
};
/** The VAT rates a document's lines start with: the company's, and each card's by its variant. */
type VatRates = NonNullable<DocumentView["vat"]>;

/** The types whose lines may withhold a part of the VAT. */
const WITHHELD_TYPES: readonly string[] = ["sales_invoice", "purchase_invoice"];
/** The types that withhold income tax, one rate for the whole document. */
const STOPAJ_TYPES: readonly string[] = [
  "freelance_receipt",
  "expense_voucher",
];

const typeOf = (type: string) =>
  BUILT_IN_DOCUMENT_TYPES.find(({ id }) => id === type) ?? null;

const draftOf = (document: CommercialDocument): Draft => ({
  id: document.id,
  version: document.version,
  type: document.type as DocumentType,
  date: document.date,
  dueDate: document.dueDate,
  accountId: document.accountId,
  currency: document.currency,
  rate: document.rate,
  pricesIncludeVat: document.pricesIncludeVat,
  documentDiscount: document.documentDiscountInput,
  vatCorrections: document.vatCorrections,
  externalRef: document.externalRef,
  note: document.note,
  shipment: document.shipment,
  lines: document.lines.map(
    ({
      description,
      discountRates,
      exemptionCode,
      id,
      item,
      itemCode,
      note,
      quantity,
      sourceLineId,
      stopajRate,
      unitCode,
      unitPrice,
      vatRate,
      withholding,
    }) => ({
      id,
      item,
      itemCode,
      description,
      quantity,
      unitCode,
      unitPrice,
      discountRates,
      vatRate,
      exemptionCode,
      withholding,
      stopajRate,
      sourceLineId,
      note,
    })
  ),
});

/** What every line says alike (a header's choice); null when they differ or say nothing. */
const shared = <Value,>(
  lines: readonly LineInput[],
  read: (line: LineInput) => Value | null | undefined
): Value | null => {
  const [first] = lines;
  const value = first === undefined ? null : (read(first) ?? null);
  return lines.every((line) => (read(line) ?? null) === value) ? value : null;
};

/** Back to the drafts, where a document left unfinished is. */
const backTo = (
  term: ReturnType<typeof useBooks>["term"],
  navigation: ReturnType<typeof useNavigation<Route>>
) => ({
  label: term("document.plural"),
  onClick: () => navigation.navigate({ view: "documents", tab: "draft" }),
});

/** What the page starts from: a new document's own values, or a draft as it was kept. */
type First = {
  readonly draft: Draft;
  readonly account: AccountRow | null;
  readonly vat: VatRates;
  /** A due day that is not the one the cari's rule gives was typed by hand. */
  readonly isDueTyped: boolean;
};

/** What a new document starts with, by its type, its cari and its day. */
const startOf = (
  call: ReturnType<typeof useBooks>["call"],
  type: DocumentType,
  account: string | null,
  date: string
): Promise<Start> =>
  call<Start>("billing.document.start", { type, account, date });

type WritingProps = {
  readonly route: EditRoute;
  readonly first: First;
  /** The first save gave the draft its row: the route is about to name it. */
  readonly onKept: (id: string) => void;
};

/** A document being written: who and when, its lines, and issuing it. */
const Writing: FC<WritingProps> = ({ first, onKept, route }) => {
  const { call, say, term } = useBooks();
  const ask = useAcceptQuestion();
  const act = useAct();
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const header = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(first.draft);
  const [account, setAccount] = useState(first.account);
  const [isDirty, setDirty] = useState(false);
  // A due day typed by hand stays; otherwise it follows the cari's rule and the date.
  const isDueTyped = useRef(first.isDueTyped);
  // The question whose answer the due day still waits for; an older one's answer is not taken.
  const asking = useRef<Promise<Start> | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [newName, setNewName] = useState("");
  const [dialog, setDialog] = useState<"account" | "reason" | "remove" | null>(
    null
  );
  // A new document's header choices, waiting for its first line.
  const [stopaj, setStopaj] = useState(() =>
    shared(first.draft.lines, ({ stopajRate }) => stopajRate as number | null)
  );
  const [vat, setVat] = useState(first.vat);
  const isBusy = useRef(false);
  const guard = useLeaveGuard(isDirty);
  const back = backTo(term, navigation);

  const { type } = draft;
  const isPurchase = typeOf(type)?.direction === "purchase";
  const isForeign = (draft.currency ?? "TRY") !== "TRY";
  const change = (patch: Partial<Draft>): void => {
    setDraft((now) => ({ ...now, ...patch }));
    setDirty(true);
    setFailure(null);
  };
  /** A header's choice, written on every line there is and on those to come. */
  const onLines = (patch: Partial<LineInput>): void =>
    change({ lines: draft.lines.map((line) => ({ ...line, ...patch })) });
  const own = (): Partial<LineInput> => ({
    ...(stopaj === null ? {} : { stopajRate: stopaj as never }),
  });
  const addLine = (line: LineInput): void =>
    change({ lines: [...draft.lines, { ...line, ...own() }] });
  const pick = (goods: GoodsRow): void => {
    const price = (isPurchase ? goods.purchasePrice : goods.salePrice) ?? 0;
    const { rate = null } = draft;
    const vatRate = isPurchase ? goods.purchaseVatRate : goods.vatRate;
    setVat(({ cards, company }) => ({
      company,
      cards: { ...cards, [goods.variant]: vatRate },
    }));
    addLine({
      item: { type: goods.itemType, id: goods.variant },
      itemCode: goods.code,
      description: goods.name,
      quantity: 10_000 as never,
      unitCode: goods.unitCode,
      // A card's price is in lira; a foreign document asks it in its own currency.
      unitPrice: (!isForeign
        ? price
        : rate === null
          ? 0
          : Math.round((price * 1_000_000) / rate)) as never,
      vatRate: (type === "expense_voucher" ? 0 : vatRate) as never,
      ...(isPurchase ? {} : { exemptionCode: goods.exemptionCode }),
      withholding:
        goods.withholding === null || !WITHHELD_TYPES.includes(type)
          ? null
          : { code: goods.withholding },
    });
  };
  /** Asks the due day of the chosen cari and day. */
  const follow = (of: string | null, date: string): void => {
    const answer = startOf(call, type, of, date);
    asking.current = answer;
    answer.then(
      ({ dueDate }) => {
        if (asking.current !== answer) return;
        asking.current = null;
        if (!isDueTyped.current) setDraft((now) => ({ ...now, dueDate }));
      },
      (error: unknown) => {
        // The question stays open: the save asks it again.
        if (asking.current === answer) setFailure(error);
      }
    );
  };
  const choose = (next: AccountRow | null): void => {
    setAccount(next);
    change({
      accountId: next?.id ?? null,
      // The cari's currency is the document's; the rate typed was another currency's.
      ...(next === null || next.currency === (draft.currency ?? "TRY")
        ? {}
        : { currency: next.currency, rate: null }),
    });
    follow(next?.id ?? null, draft.date);
  };
  /** The draft with the due day of its own cari, whose answer may still be on its way. */
  const whole = async (): Promise<Draft> => {
    if (asking.current === null || isDueTyped.current || draft.date === "")
      return draft;
    const { dueDate } = await startOf(
      call,
      type,
      draft.accountId ?? null,
      draft.date
    );
    asking.current = null;
    setDraft((now) => ({ ...now, dueDate }));
    return { ...draft, dueDate };
  };
  /** Keeps the draft; its row's id and version come back with it. */
  const keep = async (): Promise<{ id: string; version: number }> => {
    const kept = await call<{ id: string; version: number }>(
      "billing.document.write",
      await whole()
    );
    setDraft((now) => ({ ...now, ...kept }));
    setDirty(false);
    return kept;
  };
  const once = async (run: () => Promise<void>): Promise<void> => {
    if (isBusy.current) return;
    isBusy.current = true;
    setFailure(null);
    try {
      await run();
    } catch (error) {
      if (fieldError(error, "reason") === undefined) setFailure(error);
      else setDialog("reason");
    } finally {
      isBusy.current = false;
    }
  };
  const saveDraft = (): Promise<void> =>
    once(async () => {
      const { id } = await keep();
      toast.success("Taslak kaydedildi.");
      if (route.id === undefined) {
        guard.release();
        onKept(id);
        land({ view: "document-edit", id }, "replace");
      }
    });
  const issue = (reason = ""): Promise<void> =>
    once(async () => {
      const kept = await keep();
      const issued = await ask((yes) =>
        call<{ id: string; number: string }>("billing.invoice.issue", {
          ...kept,
          reason,
          ...yes,
        })
      );
      if (issued === null) return;
      const { id, number } = issued;
      toast.success(`${typeLabel(type)} ${number} kaydedildi.`);
      guard.release();
      land({ view: "document", id }, "replace");
    });
  const errorOf = (field: string): { readonly error?: string } => {
    const error = fieldError(failure, field);
    return error === undefined ? {} : { error };
  };
  const goTo = ({ field }: DocumentIssue): void => {
    const name = field.split(".")[0] ?? "";
    header.current
      ?.querySelector<HTMLElement>(
        `[data-field="${name === "party" ? "accountId" : name}"] :is(input, button)`
      )
      ?.focus();
  };
  // A gider pusulası has no VAT; every other document starts at the company's rate.
  const defaultVatRate = (type === "expense_voucher" ? 0 : vat.company) as Pct2;
  const discount = draft.documentDiscount;
  const shipment: Partial<Shipment> = draft.shipment ?? {};
  const ship = (patch: Partial<Shipment>): void =>
    change({ shipment: { ...shipment, ...patch } });
  const text = (
    label: string,
    value: string | null | undefined,
    onChange: (next: string) => void,
    maxLength: number
  ): ReactElement => (
    <Field label={label}>
      {(field) => (
        <Input
          {...field}
          autoComplete="off"
          maxLength={maxLength}
          value={value ?? ""}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
  const isNamed = ["accountId", "externalRef", "date", "dueDate", "rate"].some(
    (field) => fieldError(failure, field) !== undefined
  );
  const fields = (
    <div ref={header}>
      <FormGrid>
        <FormGridItem span={6} data-field="accountId">
          <AccountField
            label={term("account")}
            value={account}
            onChange={choose}
            onNew={(name) => {
              setNewName(name);
              setDialog("account");
            }}
            {...errorOf("accountId")}
          />
        </FormGridItem>
        <FormGridItem span={3} data-field="date">
          <Field label="Tarih" isRequired {...errorOf("date")}>
            {(field) => (
              <DateField
                {...field}
                value={draft.date}
                onChange={(event) => {
                  const date = event.target.value;
                  change({ date });
                  if (date !== "") follow(draft.accountId ?? null, date);
                }}
              />
            )}
          </Field>
        </FormGridItem>
        {isDebt(type) ? (
          <FormGridItem span={3} data-field="dueDate">
            <Field label="Vade" {...errorOf("dueDate")}>
              {(field) => (
                <DateField
                  {...field}
                  value={draft.dueDate ?? ""}
                  min={draft.date}
                  onChange={(event) => {
                    isDueTyped.current = true;
                    change({ dueDate: event.target.value || null });
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        ) : null}
        {SUPPLIER_TYPES.includes(type) ? (
          <FormGridItem span={6} data-field="externalRef">
            <Field
              label="Satıcının belge no"
              isRequired
              {...errorOf("externalRef")}
            >
              {(field) => (
                <Input
                  {...field}
                  autoComplete="off"
                  maxLength={60}
                  value={draft.externalRef ?? ""}
                  onChange={(event) =>
                    change({ externalRef: event.target.value || null })
                  }
                />
              )}
            </Field>
          </FormGridItem>
        ) : null}
        {isForeign ? (
          <FormGridItem span={3} data-field="rate">
            <Field
              label={`Kur (1 ${draft.currency ?? ""} kaç TL)`}
              isRequired
              {...errorOf("rate")}
            >
              {(field) => (
                <RateInput
                  {...field}
                  value={draft.rate ?? null}
                  onChange={(rate) => change({ rate: rate as never })}
                />
              )}
            </Field>
          </FormGridItem>
        ) : null}
        {STOPAJ_TYPES.includes(type) ? (
          <FormGridItem span={3}>
            <Field label="Stopaj oranı">
              {(field) => (
                <PercentInput
                  {...field}
                  value={stopaj}
                  onChange={(rate) => {
                    setStopaj(rate);
                    onLines({ stopajRate: rate as never });
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        ) : null}
        <FormGridItem span={12}>
          <Disclosure
            variant="plain"
            summary="Diğer bilgiler"
            isDefaultOpen={isDispatch(type)}
          >
            <FormGrid>
              {isDispatch(type) ? (
                <>
                  <FormGridItem span={3}>
                    {text(
                      "Plaka",
                      shipment.plate,
                      (plate) => ship({ plate }),
                      20
                    )}
                  </FormGridItem>
                  <FormGridItem span={3}>
                    {text(
                      "Sürücü",
                      shipment.driverName,
                      (driverName) => ship({ driverName }),
                      120
                    )}
                  </FormGridItem>
                  <FormGridItem span={3}>
                    {text(
                      "Sürücünün TC kimlik no",
                      shipment.driverId,
                      (driverId) => ship({ driverId }),
                      11
                    )}
                  </FormGridItem>
                  <FormGridItem span={3}>
                    {text(
                      "Taşıyıcı firma",
                      shipment.carrier,
                      (carrier) => ship({ carrier }),
                      200
                    )}
                  </FormGridItem>
                </>
              ) : null}
              <FormGridItem span={3}>
                <Field label="Para birimi">
                  {(field) => (
                    <Select
                      {...field}
                      label="Para birimi"
                      value={draft.currency ?? "TRY"}
                      // A cari is kept in one currency, and so are its documents.
                      isDisabled={account !== null}
                      onChange={(currency) =>
                        change({
                          currency,
                          // The rate typed was another currency's.
                          rate: null,
                        })
                      }
                      options={[...CURRENCY_OPTIONS]}
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={3}>
                <Field label="Belge iskontosu">
                  {(field) => (
                    <PercentInput
                      {...field}
                      value={
                        discount != null && "rate" in discount
                          ? (discount.rate as number)
                          : null
                      }
                      onChange={(rate) =>
                        change({
                          documentDiscount:
                            rate === null || rate === 0
                              ? null
                              : ({ rate } as never),
                        })
                      }
                    />
                  )}
                </Field>
              </FormGridItem>
              <FormGridItem span={12}>
                {text("Not", draft.note, (note) => change({ note }), 500)}
              </FormGridItem>
              <FormGridItem span={12}>
                <Checkbox
                  label="Birim fiyatlara KDV dahil"
                  checked={draft.pricesIncludeVat === true}
                  onChange={(event) =>
                    change({ pricesIncludeVat: event.target.checked })
                  }
                />
              </FormGridItem>
            </FormGrid>
          </Disclosure>
        </FormGridItem>
      </FormGrid>
    </div>
  );
  return (
    <>
      <RecordPage
        title={typeLabel(type)}
        reference={typeLabel(type)}
        status={stateOf("draft")}
        back={back}
        actions={
          draft.id === null
            ? []
            : [
                {
                  id: "remove",
                  label: "Taslağı sil",
                  onSelect: () => setDialog("remove"),
                  isWrite: true,
                },
              ]
        }
        testId="document-edit"
        tabs={[
          {
            id: "lines",
            label: "Belge",
            content: (
              <CommercialDocumentEditor
                // The sheet asks who it is for by name; the row takes it from the cari.
                value={
                  {
                    ...draft,
                    party: account === null ? null : { name: account.name },
                  } as DraftInput
                }
                onChange={({ lines, vatCorrections = [] }) =>
                  change({ lines, vatCorrections })
                }
                defaultVatRate={defaultVatRate}
                rateOf={({ item }) =>
                  (vat.cards[item?.id ?? ""] as Pct2 | undefined) ?? null
                }
                type={typeOf(type)}
                title="Bilgiler"
                header={fields}
                onHeaderIssue={goTo}
                addForm={
                  <GoodsPicker
                    isPurchase={isPurchase}
                    onPick={pick}
                    onType={(description) =>
                      addLine({
                        description,
                        quantity: 10_000 as never,
                        unitCode: "C62",
                        // As the other lines without a card, or at the company's rate.
                        ...cardlessVat(draft.lines, defaultVatRate),
                      })
                    }
                  />
                }
                onSaveDraft={saveDraft}
                onSubmit={() => issue()}
                submitLabel={TYPE_ACTIONS[type].issue}
                problem={failure === null || isNamed ? null : sayError(failure)}
              />
            ),
          },
        ]}
      />
      {dialog === "account" ? (
        <NewAccountDialog
          kind={isPurchase ? "supplier" : "customer"}
          name={newName}
          onClose={() => setDialog(null)}
          onSaved={(id) => {
            setDialog(null);
            void call<AccountRow>("party.account:get", id).then(
              choose,
              setFailure
            );
          }}
        />
      ) : null}
      {dialog === "reason" ? (
        <PromptDialog
          isOpen
          onClose={() => setDialog(null)}
          title="Risk limiti aşılıyor"
          description={say(
            "Bu belge cari için belirlenen risk limitini aşıyor. Yine de kesmek için nedenini yazın."
          )}
          label="Limit aşımının nedeni"
          isRequired
          maxLength={300}
          submitLabel={TYPE_ACTIONS[type].issue}
          cancelLabel="Vazgeç"
          onSubmit={async (reason) => {
            setDialog(null);
            await issue(reason);
          }}
        />
      ) : null}
      <ConfirmDialog
        isOpen={dialog === "remove"}
        onClose={() => setDialog(null)}
        kind="destructive"
        title="Taslak silinsin mi?"
        description="Kesilmemiş belge listeden kalkar; borca ve stoğa hiç yazılmamıştı."
        confirmLabel="Taslağı sil"
        onConfirm={async () => {
          setDialog(null);
          if (
            await act(
              "billing.document:remove",
              { id: draft.id, version: draft.version },
              "Taslak silindi."
            )
          ) {
            guard.release();
            land({ view: "documents", tab: "draft" }, "replace");
          }
        }}
      />
      <ConfirmDialog
        isOpen={guard.isAsking}
        onClose={guard.stay}
        kind="destructive"
        title="Kaydedilmemiş değişiklikler var"
        description="Çıkarsanız bu belgede yazdıklarınız kaydedilmez."
        confirmLabel="Kaydetmeden çık"
        cancelLabel="Belgede kal"
        onConfirm={guard.proceed}
      />
    </>
  );
};

/** What is on the page: whose route it was read for, and the row its first save made. */
type Shown = {
  readonly session: number;
  readonly route: string;
  readonly kept: string | null;
  readonly first: First;
};

/** Reads what is written on; another document's page starts anew, a first save does not. */
const DocumentEditPage: FC<{ readonly route: EditRoute }> = ({ route }) => {
  const { call, term } = useBooks();
  const navigation = useNavigation<Route>();
  const [shown, setShown] = useState<Shown | null>(null);
  const key = JSON.stringify([route.id, route.type, route.account]);
  const isKept = route.id !== undefined && shown?.kept === route.id;
  const isShown = shown?.route === key || isKept;
  const load = useLoad(async (): Promise<{
    readonly key: string;
    readonly first: First;
  } | null> => {
    // What is being typed stays: only another document is read.
    if (isShown) return null;
    if (route.id !== undefined) {
      const { document, vat } = await call<DocumentView>(
        "billing.document.view",
        { id: route.id }
      );
      const draft = draftOf(document);
      const [account, start] = await Promise.all([
        document.accountId === null
          ? null
          : call<AccountRow>("party.account:get", document.accountId),
        startOf(call, draft.type, document.accountId, document.date),
      ]);
      return {
        key,
        first: {
          draft,
          account,
          vat: vat ?? { company: start.vatRate, cards: {} },
          isDueTyped: document.dueDate !== start.dueDate,
        },
      };
    }
    const type = route.type ?? "sales_invoice";
    const date = todayIso();
    const [start, account] = await Promise.all([
      startOf(call, type, route.account ?? null, date),
      route.account === undefined
        ? null
        : call<AccountRow>("party.account:get", route.account),
    ]);
    return {
      key,
      first: {
        account,
        vat: { company: start.vatRate, cards: {} },
        isDueTyped: false,
        draft: {
          id: null,
          version: null,
          type,
          date,
          dueDate: start.dueDate,
          accountId: route.account ?? null,
          currency: start.currency,
          rate: null,
          pricesIncludeVat: start.pricesIncludeVat,
          documentDiscount: null,
          vatCorrections: [],
          externalRef: null,
          note: null,
          shipment: null,
          lines: [],
        },
      },
    };
  }, [route.id, route.type, route.account]);
  if (isKept && shown.route !== key) setShown({ ...shown, route: key });
  else if (!isShown && load.data?.key === key)
    setShown({
      session: (shown?.session ?? 0) + 1,
      route: key,
      kept: null,
      first: load.data.first,
    });
  if (shown === null || !isShown)
    return (
      <RecordPage
        title={term("document")}
        back={backTo(term, navigation)}
        tabs={[]}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
      />
    );
  return (
    <Writing
      key={shown.session}
      route={route}
      first={shown.first}
      onKept={(kept) =>
        setShown((now) => (now === null ? now : { ...now, kept }))
      }
    />
  );
};

export { DocumentEditPage };
