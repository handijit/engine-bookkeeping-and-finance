import { fieldError, todayIso } from "@handijitcom/app-kit";
import { sayError, useLoad } from "@handijitcom/app-kit/program-react";
import {
  RecordPage,
  useLeaveGuard,
  useNavigation,
} from "@handijitcom/app-kit/react";
import {
  BUILT_IN_DOCUMENT_TYPES,
  type CommercialDocument,
  type DocumentIssue,
  type DraftInput,
  type LineInput,
} from "@handijitcom/domain-commercial-document";
import type { Pct2 } from "@handijitcom/decimal";
import { CommercialDocumentEditor } from "@handijitcom/domain-commercial-document/react";
import { vatRateOn } from "@handijitcom/domain-tax";
import {
  ACCOUNT_CURRENCIES,
  SUPPLIER_TYPES,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { DocumentType } from "@handijitcom/engine-bookkeeping-and-finance";
import {
  isInForce,
  TAX_EXEMPTION_REASONS,
  WITHHOLDINGS,
} from "@handijitcom/tr-codes";
import {
  Checkbox,
  Combobox,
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
};

/** The types whose lines may withhold a part of the VAT. */
const WITHHELD_TYPES: readonly string[] = ["sales_invoice", "purchase_invoice"];
/** The types that withhold income tax, one rate for the whole document. */
const STOPAJ_TYPES: readonly string[] = [
  "freelance_receipt",
  "expense_voucher",
];
/** GİB's lists a sale without VAT takes its reason from; the others are of other taxes. */
const EXEMPTIONS = TAX_EXEMPTION_REASONS.filter(
  ({ code, group }) => group === "partial" || group === "full" || code === "351"
);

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

/** A document being written: who and when, its lines, and issuing it. */
const DocumentEditPage: FC<{ readonly route: EditRoute }> = ({ route }) => {
  const { call, term } = useBooks();
  const act = useAct();
  const navigation = useNavigation<Route>();
  const header = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [account, setAccount] = useState<AccountRow | null>(null);
  const [isDirty, setDirty] = useState(false);
  // A due day typed by hand stays; otherwise it follows the cari's rule and the date.
  const [isDueTyped, setDueTyped] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [dialog, setDialog] = useState<"account" | "reason" | "remove" | null>(
    null
  );
  // A new document's header choices, waiting for its first line.
  const [stopaj, setStopaj] = useState<number | null>(null);
  const [withheld, setWithheld] = useState<string | null>(null);
  const isBusy = useRef(false);
  const guard = useLeaveGuard(isDirty);

  const startOf = (
    type: DocumentType,
    of: string | null,
    date: string
  ): Promise<Start> =>
    call<Start>("billing.document.start", { type, account: of, date });
  const load = useLoad(async () => {
    // The first save gives the route its id; what is on screen is that draft already.
    if (route.id !== undefined && route.id === draft?.id) return null;
    if (route.id !== undefined) {
      const { document } = await call<DocumentView>("billing.document.view", {
        id: route.id,
      });
      const next = draftOf(document);
      setDraft(next);
      setStopaj(shared(next.lines, ({ stopajRate }) => stopajRate));
      setWithheld(shared(next.lines, ({ withholding }) => withholding?.code));
      setDueTyped(true);
      setAccount(
        document.accountId === null
          ? null
          : await call<AccountRow>("party.account:get", document.accountId)
      );
      return null;
    }
    const type = route.type ?? "sales_invoice";
    const date = todayIso();
    const [start, owner] = await Promise.all([
      startOf(type, route.account ?? null, date),
      route.account === undefined
        ? null
        : call<AccountRow>("party.account:get", route.account),
    ]);
    setAccount(owner);
    setDraft({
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
      externalRef: null,
      note: null,
      shipment: null,
      lines: [],
    });
    return null;
  }, [route.id, route.type, route.account]);

  const back = {
    label: term("document.plural"),
    onClick: () => navigation.navigate({ view: "documents", tab: "draft" }),
  };
  if (draft === null)
    return (
      <RecordPage
        title={term("document")}
        back={back}
        tabs={[]}
        isLoading={load.isLoading}
        error={load.error}
        onRetry={load.reload}
      />
    );

  const { type } = draft;
  const isPurchase = typeOf(type)?.direction === "purchase";
  const isForeign = (draft.currency ?? "TRY") !== "TRY";
  const change = (patch: Partial<Draft>): void => {
    setDraft((now) => (now === null ? now : { ...now, ...patch }));
    setDirty(true);
    setFailure(null);
  };
  /** A header's choice, written on every line there is and on those to come. */
  const onLines = (patch: Partial<LineInput>): void =>
    change({ lines: draft.lines.map((line) => ({ ...line, ...patch })) });
  const own = (): Partial<LineInput> => ({
    ...(stopaj === null ? {} : { stopajRate: stopaj as never }),
    ...(withheld === null ? {} : { withholding: { code: withheld } }),
  });
  const addLine = (line: LineInput): void =>
    change({ lines: [...draft.lines, { ...line, ...own() }] });
  const pick = (goods: GoodsRow): void => {
    const price = (isPurchase ? goods.purchasePrice : goods.salePrice) ?? 0;
    const { rate = null } = draft;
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
      vatRate: (type === "expense_voucher" ? 0 : goods.vatRate) as never,
      withholding:
        goods.withholding === null || !WITHHELD_TYPES.includes(type)
          ? null
          : { code: goods.withholding },
    });
  };
  const follow = async (
    of: string | null,
    date: string,
    isNewAccount: boolean
  ): Promise<void> => {
    try {
      const start = await startOf(type, of, date);
      setDraft((now) =>
        now === null
          ? now
          : {
              ...now,
              ...(isDueTyped ? {} : { dueDate: start.dueDate }),
              ...(isNewAccount ? { currency: start.currency } : {}),
            }
      );
    } catch (error) {
      setFailure(error);
    }
  };
  const choose = (next: AccountRow | null): void => {
    setAccount(next);
    change({ accountId: next?.id ?? null });
    void follow(next?.id ?? null, draft.date, next !== null);
  };
  /** Keeps the draft; its row's id and version come back with it. */
  const keep = async (): Promise<{ id: string; version: number }> => {
    const kept = await call<{ id: string; version: number }>(
      "billing.document.write",
      draft
    );
    setDraft((now) => (now === null ? now : { ...now, ...kept }));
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
        navigation.replace({ view: "document-edit", id });
      }
    });
  const issue = (reason = ""): Promise<void> =>
    once(async () => {
      const kept = await keep();
      const { id, number } = await call<{ id: string; number: string }>(
        "billing.invoice.issue",
        { ...kept, reason }
      );
      toast.success(`${typeLabel(type)} ${number} kaydedildi.`);
      guard.release();
      navigation.replace({ view: "document", id });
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
  const hasZeroVat =
    typeOf(type)?.taxDocument === true &&
    draft.lines.some(({ vatRate }) => (vatRate ?? 0) === 0);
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
            onNew={() => setDialog("account")}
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
                  if (date !== "")
                    void follow(draft.accountId ?? null, date, false);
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
                    setDueTyped(true);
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
        {hasZeroVat ? (
          <FormGridItem span={12}>
            <Field label="KDV alınmayan satırların istisna nedeni" isRequired>
              {(field) => (
                <Combobox
                  {...field}
                  label="KDV alınmayan satırların istisna nedeni"
                  value={
                    draft.lines.find(({ vatRate }) => (vatRate ?? 0) === 0)
                      ?.exemptionCode ?? null
                  }
                  onChange={(code) =>
                    change({
                      lines: draft.lines.map((line) =>
                        (line.vatRate ?? 0) === 0
                          ? { ...line, exemptionCode: code }
                          : line
                      ),
                    })
                  }
                  options={EXEMPTIONS.map(({ code, name }) => ({
                    value: code,
                    label: `${code} · ${name}`,
                  }))}
                  labels={{
                    placeholder: "Seçin",
                    searchPlaceholder: "Kod ya da ad",
                    emptyMessage: "Bu aramayla neden yok.",
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        ) : null}
        <FormGridItem span={12}>
          <Disclosure summary="Diğer bilgiler" isDefaultOpen={isDispatch(type)}>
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
                          ...(currency === "TRY" ? { rate: null } : {}),
                        })
                      }
                      options={ACCOUNT_CURRENCIES.map((code) => ({
                        value: code,
                        label: code === "TRY" ? "Türk lirası" : code,
                      }))}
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
              {WITHHELD_TYPES.includes(type) ? (
                <FormGridItem span={6}>
                  <Field label="KDV tevkifatı">
                    {(field) => (
                      <Combobox
                        {...field}
                        label="KDV tevkifatı"
                        isClearable
                        value={withheld}
                        onChange={(code) => {
                          setWithheld(code);
                          onLines({
                            withholding: code === null ? null : { code },
                          });
                        }}
                        options={WITHHOLDINGS.filter((row) =>
                          isInForce(row, draft.date)
                        ).map(({ code, denominator, numerator, title }) => ({
                          value: code,
                          label: `${code} · ${title}`,
                          description: `KDV'nin ${String(numerator)}/${String(denominator)} kadarını alıcı öder`,
                        }))}
                        labels={{
                          placeholder: "Yok",
                          searchPlaceholder: "Kod ya da ad",
                          emptyMessage: "Bu aramayla tevkifat yok.",
                          clearLabel: "Tevkifatı kaldır",
                        }}
                      />
                    )}
                  </Field>
                </FormGridItem>
              ) : null}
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
                onChange={(next) => change({ lines: next.lines })}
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
                        // A line typed by hand starts at the general rate, never as exempt.
                        vatRate: (type === "expense_voucher"
                          ? 0
                          : vatRateOn("general", todayIso())) as Pct2,
                      })
                    }
                  />
                }
                onSaveDraft={() => void saveDraft()}
                onSubmit={() => void issue()}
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
          onClose={() => setDialog(null)}
          onSaved={(id) => {
            setDialog(null);
            void call<AccountRow>("party.account:get", id).then(choose);
          }}
        />
      ) : null}
      {dialog === "reason" ? (
        <PromptDialog
          isOpen
          onClose={() => setDialog(null)}
          title="Risk limiti aşılıyor"
          description="Bu belge cari için belirlenen risk limitini aşıyor. Yine de kesmek için nedenini yazın."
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
            navigation.replace({ view: "documents", tab: "draft" });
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

export { DocumentEditPage };
