import { formatDay } from "@handijitcom/app-kit";
import { addDays } from "@handijitcom/date";
import type { Kurus, Rate6 } from "@handijitcom/decimal";
import type {
  CommercialDocument,
  DocumentLine,
  DraftInput,
  DraftPatch,
  LineInput,
} from "@handijitcom/domain-commercial-document";
import {
  COMMERCIAL_DOCUMENT_RECORD_TYPES,
  SALES_INVOICE_TYPES,
} from "@handijitcom/domain-commercial-document";
import {
  documentSearchFilter,
  seriesRecordService,
} from "@handijitcom/domain-commercial-document/sqlite";
import type {
  Account,
  AccountId,
  Movement,
  MovementId,
} from "@handijitcom/domain-party";
import { computeDueDate } from "@handijitcom/domain-party";
import type {
  EarlyDiscountLine,
  PlanDetail,
  PlanInput,
} from "@handijitcom/domain-billing-schedule";
import type { TreasuryAccountId } from "@handijitcom/domain-treasury";
import { TREASURY_RECORD_TYPES } from "@handijitcom/domain-treasury";
import {
  COLLECTED_TYPES,
  DEBT_TYPES,
  DISPATCH_INVOICED,
  DISPATCH_TYPES,
  DOCUMENT,
  DOCUMENT_OPEN,
  DOCUMENT_RETURNED,
  DOCUMENT_STATES,
  DOCUMENT_TYPES,
  DOCUMENT_VOID,
  DUE_DAY,
  DUE_LINE_SQL,
  DUE_OWN_DAY_SQL,
  DUE_REST_SQL,
  FALLS_DUE,
  INVOICE_WITHIN,
  IS_PLANNED,
  MOVED_DEBT_SQL,
  MONEY_TEXTS,
  OUTPUT,
  outputOfDocument,
  PLAN_DAY,
  PLAN_LINES,
  planMovements,
  PRODUCT,
  SERIES,
  SUPPLIER_TYPES,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type {
  DocumentState,
  DocumentType,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  inClause,
  operation,
  operationTable,
  rangeClause,
  withColumns,
  workText,
} from "@handijitcom/engine-kit/sqlite";
import type { Clause, OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { createDiscountReturns, DISCOUNT_RETURN } from "../discount-returns";
import { DOCUMENT_ITEM, goodsOf, goodsOfProduct, LINE } from "../goods";
import type { GoodsSource } from "../goods";
import { ask, hit, IN, quoted, readFound, refuse } from "../kit";
import type { Found } from "../kit";
import { SALE_STANDS } from "../journal";
import { UNBILLED_TASK } from "../world";
import type { BookkeepingWorld } from "../world";
import type { TreasuryFaces } from "./treasury";
import { documentColumns, phoneColumns } from "../list-columns";

/** What a document posts under in the cari's ledger, and what a task of it points at. */
const DOCUMENT_SOURCE = COMMERCIAL_DOCUMENT_RECORD_TYPES.document;
const OVER_LIMIT_KEY = "over-limit";
const BASE_CURRENCY = "TRY";
/** An uninvoiced dispatch's task opens two days before its last day. */
const UNBILLED_AFTER = INVOICE_WITHIN - 2;

/** How the money of a movement went, in words; one with no method has none. */
const METHOD_WORDS: ReadonlyMap<string | null, string> = new Map(
  Object.entries(MONEY_TEXTS.methods)
);
const TYPE_LABELS: ReadonlyMap<string, string> = new Map(
  DOCUMENT_TYPES.map(({ label, value }) => [value, label])
);
const TYPE_VALUES = DOCUMENT_TYPES.map(({ value }) => value) as [
  DocumentType,
  ...DocumentType[],
];

/** What a document is turned into: a dispatch into its invoice, a proforma into a sale. */
const NEXT_TYPE: Readonly<Record<string, DocumentType>> = {
  sales_dispatch: "sales_invoice",
  purchase_dispatch: "purchase_invoice",
  proforma: "sales_invoice",
};
const RETURN_TYPE: Readonly<Record<string, DocumentType>> = {
  sales_invoice: "sales_return",
  purchase_invoice: "purchase_return",
};

/** The series a file starts with, one a document type; the sales invoice's own are its service's. */
const FIRST_SERIES: readonly (readonly [string, DocumentType])[] = [
  ["SIR", "sales_dispatch"],
  ["ALF", "purchase_invoice"],
  ["ALI", "purchase_dispatch"],
  ["AIF", "purchase_return"],
  ["GPS", "expense_voucher"],
  ["SMM", "freelance_receipt"],
  ["PRF", "proforma"],
];

const isOneOf = (types: readonly string[], type: string): boolean =>
  types.includes(type);

/** Opens the number series that are missing; one whose letters are taken is left to the user. */
const ensureSeries = ({ documents, invoices }: BookkeepingWorld): void => {
  invoices.ensureSeries();
  const taken = new Set(documents.series.list().map(({ prefix }) => prefix));
  for (const [prefix, documentType] of FIRST_SERIES)
    if (
      documents.series.list({ documentType }).length === 0 &&
      !taken.has(prefix)
    )
      documents.series.create({
        prefix,
        name: TYPE_LABELS.get(documentType) as string,
        documentType,
        isDefault: true,
      });
};

/** Money that moves for a cari, inside the caller's transaction. */
type CashInput = {
  readonly way: "in" | "out";
  readonly account: string;
  readonly amount: number;
  readonly date: string;
  readonly method: "cash" | "wire_transfer" | "card";
  /** The till, bank or card; none: the first of the method's kind. */
  readonly place?: string | null;
  readonly rate?: number | null;
  readonly description?: string;
  /** The document it is paid for, closed first. */
  readonly document?: string | null;
  /** Whether the early payment discount of the debts it closes is given. */
  readonly discount?: boolean;
  /** The questions the user said yes to. */
  readonly accept?: readonly string[];
};

/** What the other modules and a sector call inside their own transaction. */
type BillingFaces = {
  readonly moneyWithin: (input: CashInput) => {
    readonly id: string;
    readonly number: string | null;
  };
  /** A document's own number: the other side's for one it numbered. */
  readonly numberOf: (document: CommercialDocument) => string;
  /** A draft; one that is issued never changes. */
  readonly draftOf: (id: string) => CommercialDocument;
  readonly checkSupplierNumber: (
    draft: Pick<CommercialDocument, "accountId" | "externalRef" | "type">,
    id: string | null
  ) => void;
  /** What is open of a document, the first day first. */
  readonly openDebtsOf: (document: string) => readonly OpenDebt[];
  /** What the returns of a document closed of its debt: no money was paid for that. */
  readonly returnedOf: (document: string) => number;
  /**
   * Makes a draft final. With a `plan` its debt is written as the plan's lines, each with its own
   * day, so that Vadeler, the aging and the lateness letters go by the days agreed.
   */
  readonly issueWithin: (input: {
    readonly id: string;
    readonly version: number;
    /** Why it is issued though the cari's risk limit is passed. */
    readonly reason?: string;
    readonly plan?: InvoicePlan;
  }) => {
    readonly document: CommercialDocument;
    readonly plan: PlanDetail | null;
  };
  /**
   * Issues the cancelled invoice of a sale that stands again, with the same lines, to the card as
   * it is now. The plan and the goods go over to the new invoice; neither is written twice.
   */
  readonly reissueWithin: (id: string) => CommercialDocument;
  /**
   * Takes back a sale whose invoice is cancelled already: its plan and its goods. What was paid
   * stays the cari's until it is given back.
   */
  readonly cancelSaleWithin: (input: {
    readonly id: string;
    readonly reason: string;
  }) => void;
};

/** The days an invoice is paid on: the lines of its plan (`domain-billing-schedule`). */
type InvoicePlan = Omit<
  PlanInput,
  "accountId" | "date" | "name" | "sourceId" | "sourceType" | "total"
>;

/** The cari movements of a document (its id twice): its own debt, or the lines of its plan. */
const DOCUMENT_MOVEMENTS = `SELECT movement_id FROM commercialdocument_document
    WHERE id = ? AND movement_id IS NOT NULL
  UNION ALL ${planMovements("?")}`;

const numberOf = ({
  externalRef,
  number,
  type,
}: Pick<CommercialDocument, "externalRef" | "number" | "type">): string =>
  (isOneOf(SUPPLIER_TYPES, type) ? (externalRef ?? number) : number) ??
  "Taslak";

/** A debt money closes, before the oldest of the others. */
type Target = {
  readonly movementId: MovementId;
  readonly amount: number;
  /** Paid early in full: what its discount leaves closes it. */
  readonly isEarly: boolean;
};

/** An open debt: a document has one, or a line for each day of its plan. */
type OpenDebt = { readonly movementId: MovementId; readonly open: number };

/** Which debts an amount goes to: the document it is paid for, then those with a discount. */
const targetsOf = ({
  amount,
  bill,
  early,
}: {
  readonly amount: number;
  readonly bill: readonly OpenDebt[];
  readonly early: readonly EarlyDiscountLine[];
}): readonly Target[] => {
  const targets: Target[] = [];
  let left = amount;
  const isPaidByPart = new Set<string>();
  for (const { movementId, open } of bill) {
    const discounted = early.find((line) => line.movementId === movementId);
    if (left === 0) break;
    const isEarly = discounted !== undefined && discounted.payable <= left;
    const paid = isEarly ? discounted.payable : Math.min(open, left);
    targets.push({ movementId, amount: paid, isEarly });
    isPaidByPart.add(movementId);
    left -= paid;
  }
  for (const line of early)
    if (!isPaidByPart.has(line.movementId) && line.payable <= left) {
      targets.push({
        movementId: line.movementId,
        amount: line.payable,
        isEarly: true,
      });
      left -= line.payable;
    }
  return targets;
};

/** A line of another document as a new draft takes it: what was written, linked to nothing. */
const copiedLine = (line: DocumentLine): LineInput => ({
  item: line.item,
  itemCode: line.itemCode,
  description: line.description,
  quantity: line.quantity,
  unitCode: line.unitCode,
  unitPrice: line.unitPrice,
  discountRates: line.discountRates,
  discountAmount: line.discountAmount,
  vatRate: line.vatRate,
  exemptionCode: line.exemptionCode,
  withholding: line.withholding,
  stopajRate: line.stopajRate,
  tracksStock: line.tracksStock,
  note: line.note,
});

const createBillingFaces = (
  world: BookkeepingWorld,
  { openAccount }: TreasuryFaces
): BillingFaces => {
  const {
    billingSchedule,
    clock,
    documents,
    invoices,
    outputs,
    party,
    read,
    riskOf,
    settle,
    stock,
    treasury,
  } = world;
  const discountReturns = createDiscountReturns(world);
  /** What is open of a document, the first day first. */
  const openDebtsOf = (document: string): readonly OpenDebt[] =>
    read.all<OpenDebt>(
      `SELECT o.movement_id AS movementId, o.open_amount AS open
        FROM party_open_item o JOIN party_movement m ON m.id = o.movement_id
        LEFT JOIN party_item_due d ON d.movement_id = m.id AND d.deleted_at IS NULL
        WHERE o.movement_id IN (${DOCUMENT_MOVEMENTS})
        ORDER BY COALESCE(d.due_on, m.due_date), m.id`,
      document,
      document
    );
  const returnedOf = (document: string): number =>
    (
      read.one<{ amount: number | null }>(
        `SELECT SUM(a.amount) AS amount FROM party_allocation a
          JOIN party_movement back ON back.id = a.credit_id AND back.source_type = ?
          WHERE a.debit_id IN (${DOCUMENT_MOVEMENTS})
            AND a.reversal_of IS NULL AND a.reversed_by IS NULL`,
        DOCUMENT_SOURCE,
        document,
        document
      ) as { amount: number | null }
    ).amount ?? 0;
  const draftOf = (id: string): CommercialDocument => {
    const document =
      documents.get(id) ??
      refuse("NOT_FOUND", "Belge bulunamadı.", { field: "id" });
    if (document.storedStatus !== "draft")
      refuse(
        "WRONG_STATUS",
        "Kesilmiş belge değişmez; iptal edip yenisini kesin."
      );
    return document;
  };
  /** The other side's number is written once: the same invoice is not entered twice. */
  const checkSupplierNumber: BillingFaces["checkSupplierNumber"] = (
    draft,
    id
  ) => {
    if (!isOneOf(SUPPLIER_TYPES, draft.type) || draft.externalRef === null)
      return;
    const twin = read.one(
      `SELECT 1 FROM commercialdocument_document doc WHERE doc.account_id = ? AND doc.type = ?
          AND doc.external_ref = ? AND doc.id <> ? AND doc.deleted_at IS NULL AND NOT ${DOCUMENT_VOID}`,
      draft.accountId,
      draft.type,
      draft.externalRef,
      id ?? ""
    );
    if (twin !== undefined)
      refuse(
        "CONFLICT",
        `${draft.externalRef} numaralı belge bu cariye zaten yazılmış.`,
        { field: "externalRef" }
      );
  };
  /** A return closes what is open of the document it takes back, before any other debt. */
  const closeReturned = ({
    id,
    movementId,
    type,
  }: CommercialDocument): void => {
    if (
      movementId === null ||
      !Object.values(RETURN_TYPE).includes(type as DocumentType)
    )
      return;
    const back = movementId as MovementId;
    // Its share of an early payment discount is taken off it first.
    if (type === "sales_return")
      discountReturns.take(id, party.ledger.get(back) as Movement);
    let left: number = (party.ledger.get(back) as Movement).openAmount;
    // What it was drawn from is all a document just issued is linked to.
    for (const { sourceId } of documents.links(id)) {
      for (const { movementId: debt, open } of openDebtsOf(sourceId)) {
        const part = Math.min(open, left) as Kurus;
        if (part === 0) return;
        if (type === "sales_return") party.ledger.allocate(debt, back, part);
        else party.ledger.allocate(back, debt, part);
        left -= part;
      }
    }
  };
  /** The cancelled invoice of a sale that stands, and the plan that waits with it. */
  const waitingSale = (
    id: string
  ): { readonly document: CommercialDocument; readonly plan: PlanDetail } => {
    const document =
      documents.get(id) ??
      refuse("NOT_FOUND", "Belge bulunamadı.", { field: "id" });
    const [plan] = billingSchedule.listPlans({
      sourceType: DOCUMENT_SOURCE,
      sourceId: id,
      status: "active",
    });
    return document.status !== "cancelled" || plan === undefined
      ? refuse("WRONG_STATUS", "Bu satışın faturası iptal edilmemiş.")
      : { document, plan: billingSchedule.getPlan(plan.id) };
  };
  const takeGoodsBack = ({ lines }: CommercialDocument): void => {
    for (const { id } of lines) stock.reverse({ type: LINE, id });
  };
  return {
    draftOf,
    checkSupplierNumber,
    openDebtsOf,
    returnedOf,
    reissueWithin: (id) => {
      const { document: old, plan } = waitingSale(id);
      const draft = documents.createDraft({
        type: old.type,
        date: clock.today(),
        dueDate: old.dueDate,
        accountId: old.accountId,
        currency: old.currency,
        rate: old.rate,
        rateDate: old.rateDate,
        pricesIncludeVat: old.pricesIncludeVat,
        documentDiscount: old.documentDiscountInput,
        note: old.note,
        lines: old.lines.map(copiedLine),
      });
      // The goods stand under the invoice's lines: they leave the old ones for the new.
      takeGoodsBack(old);
      const issued = invoices.issue(draft.id, draft.version, {
        postsDebt: false,
      });
      billingSchedule.movePlanSource(plan.id, plan.version, {
        sourceType: DOCUMENT_SOURCE,
        sourceId: issued.id,
        name: numberOf(issued),
      });
      outputs.render({
        output: outputOfDocument(issued.type as DocumentType),
        record: issued.id,
      });
      return issued;
    },
    cancelSaleWithin: ({ id, reason }) => {
      const { document, plan } = waitingSale(id);
      for (const { allocation } of read.all<{ allocation: string }>(
        `SELECT p.id AS allocation FROM party_allocation p
          WHERE p.reversal_of IS NULL AND p.reversed_by IS NULL
            AND p.debit_id IN (SELECT line.party_movement_id FROM billingschedule_accrual line
              WHERE line.source_type = ? AND line.source_id = ? AND line.deleted_at IS NULL)`,
        DOCUMENT_SOURCE,
        id
      ))
        party.ledger.unallocate(allocation as never);
      billingSchedule.cancelPlan(plan.id, plan.version, reason, clock.today());
      takeGoodsBack(document);
      settle(document.accountId as string);
    },
    numberOf,
    issueWithin: ({ id, plan, reason = "", version }) => {
      const draft = draftOf(id);
      const { accountId, totals, type } = draft;
      if (isOneOf(SUPPLIER_TYPES, type) && (draft.externalRef ?? "") === "")
        refuse("INVALID", "Satıcının belge numarasını yazın.", {
          field: "externalRef",
        });
      checkSupplierNumber(draft, id);
      const risk =
        accountId === null || !isOneOf(COLLECTED_TYPES, type)
          ? null
          : riskOf(accountId, totals.payable);
      if (risk?.exceeded === true && reason === "")
        refuse(
          "INVALID",
          "Bu belge carinin risk limitini aşar; neden kesildiğini belirtin.",
          {
            field: "reason",
            details: { limit: risk.limit, risk: risk.risk },
          }
        );
      const postsDebt = plan === undefined;
      const issued = isOneOf(SALES_INVOICE_TYPES, type)
        ? invoices.issue(id, version, { postsDebt })
        : documents.finalize(id, version, { postsDebt });
      if (risk?.exceeded === true)
        documents.recordFollowUp(id, OVER_LIMIT_KEY, reason);
      const planned =
        plan === undefined
          ? null
          : billingSchedule.createPlan({
              ...plan,
              accountId: issued.accountId as never,
              sourceType: DOCUMENT_SOURCE,
              sourceId: id,
              name: numberOf(issued),
              date: issued.date,
              total: issued.totals.payable as Kurus,
            });
      closeReturned(issued);
      if (issued.accountId !== null) settle(issued.accountId);
      // Kept as it was issued (ORTAK section 15): what the company chooses later is for later papers.
      outputs.render({ output: outputOfDocument(type), record: id });
      return { document: issued, plan: planned };
    },
    moneyWithin: ({
      accept = [],
      account,
      amount,
      date,
      description = "",
      discount = false,
      document = null,
      method,
      place = null,
      rate = null,
      way,
    }) => {
      const owner =
        party.accounts.get(account as AccountId) ??
        refuse("NOT_FOUND", "Cari bulunamadı.", { field: "account" });
      if (owner.currency !== BASE_CURRENCY && rate === null)
        refuse(
          "INVALID",
          `${owner.currency} carisinde kur gerekir: 1 ${owner.currency} kaç lira?`,
          { field: "rate" }
        );
      const cash =
        place === null
          ? treasury.accountFor({ method, currency: owner.currency })
          : openAccount(place);
      const bill = document === null ? null : documents.get(document);
      if (document !== null && bill?.accountId !== owner.id)
        refuse("NOT_FOUND", "Belge bulunamadı.", { field: "document" });
      const debts = targetsOf({
        amount,
        bill: document === null ? [] : openDebtsOf(document),
        early: discount
          ? billingSchedule.previewEarlyDiscounts({
              accountId: owner.id,
              paidOn: date,
              scope: "account",
            })
          : [],
      });
      const { cash: source } = party.ledger[way === "in" ? "collect" : "pay"]({
        accept,
        accountId: owner.id,
        date,
        amount: amount as Kurus,
        cashAccountId: cash.id,
        method,
        description,
        ...(owner.currency === BASE_CURRENCY
          ? {}
          : { rate: rate as Rate6, rateDate: date }),
        allocate:
          debts.length === 0
            ? "none"
            : debts.map(({ amount: closed, movementId }) => ({
                movementId,
                amount: closed as Kurus,
              })),
      });
      const { partyMovementId } = treasury.getMovement(
        source.sourceId as never
      );
      for (const { isEarly, movementId } of debts)
        if (isEarly)
          billingSchedule.applyEarlyDiscount({
            movementId,
            paymentId: partyMovementId as MovementId,
          });
      // What is left of it closes the oldest of the other open debts.
      settle(owner.id);
      outputs.render({ output: OUTPUT.receipt, record: source.sourceId });
      return {
        id: source.sourceId,
        number: treasury.getMovement(source.sourceId as never).number,
      };
    },
  };
};

// --- Reading --------------------------------------------------------------------------------
const stateSql = (today: string): string => `CASE
  WHEN doc.finalized_at IS NULL THEN 'draft'
  WHEN ${DOCUMENT_VOID} THEN 'cancelled'
  WHEN doc.type IN (${quoted(DISPATCH_TYPES)}) THEN
    CASE WHEN ${DISPATCH_INVOICED} THEN 'invoiced' ELSE 'issued' END
  WHEN doc.type NOT IN (${quoted(DEBT_TYPES)}) THEN 'issued'
  WHEN ${DOCUMENT_OPEN} IS NULL THEN CASE WHEN ${DOCUMENT_RETURNED} THEN 'returned' ELSE 'paid' END
  WHEN COALESCE(${PLAN_DAY}, ${DUE_DAY}) < '${today}' THEN 'overdue'
  WHEN ${DOCUMENT_OPEN} < COALESCE(m.amount, doc.payable_amount) THEN 'partial'
  ELSE 'open' END`;
const DOCUMENT_JOINS = `LEFT JOIN party_movement m ON m.id = doc.movement_id
  LEFT JOIN party_open_item o ON o.movement_id = doc.movement_id
  LEFT JOIN party_item_due d ON d.movement_id = doc.movement_id AND d.deleted_at IS NULL`;
const DOCUMENT_TABLE = "commercialdocument_document doc";
const DOCUMENT_FROM = `${DOCUMENT_TABLE}
  ${DOCUMENT_JOINS}`;
/** The documents read in the order of one of the engine's own indexes. */
const documentsBy = (index: string): string =>
  `commercialdocument_document doc INDEXED BY bookkeeping_document_${index}_idx`;
const LISTED_FROM = documentsBy("list");
/** A sales invoice whose e-Fatura or e-Arşiv number is not written yet. */
const LACKS_E_DOCUMENT = `(doc.type IN (${quoted(SALES_INVOICE_TYPES)})
  AND doc.finalized_at IS NOT NULL AND doc.edocument_number IS NULL AND NOT ${DOCUMENT_VOID})`;
const NUMBER = `CASE WHEN doc.type IN (${quoted(SUPPLIER_TYPES)})
  THEN COALESCE(doc.external_ref, doc.number) ELSE doc.number END`;
/** What came of a document by its own return, which is no payment of it. */
const RETURNED_SHARE = `COALESCE((SELECT SUM(al.amount) FROM party_allocation al
    JOIN party_movement back ON back.id IN (al.debit_id, al.credit_id)
      AND back.source_type = '${DOCUMENT_SOURCE}' AND back.source_id <> doc.id
    WHERE al.reversal_of IS NULL AND al.reversed_by IS NULL
      AND (al.debit_id = doc.movement_id OR al.credit_id = doc.movement_id)), 0)`;
const documentSelect = (today: string): string => `doc.id, doc.version,
  doc.created_at, doc.updated_at, doc.deleted_at, ${NUMBER} AS number,
  doc.type AS document_type, doc.date, COALESCE(${PLAN_DAY}, ${DUE_DAY}, doc.due_date) AS due_date,
  doc.account_id AS account, doc.party_name, doc.note, doc.currency, doc.subtotal,
  doc.vat_total, doc.payable_amount AS payable, COALESCE(${DOCUMENT_OPEN}, 0) AS open_amount,
  CASE WHEN ${IS_DEBT} AND doc.finalized_at IS NOT NULL AND NOT ${DOCUMENT_VOID}
    THEN doc.payable_amount - COALESCE(${DOCUMENT_OPEN}, 0) - ${RETURNED_SHARE} END AS paid,
  ${stateSql(today)} AS state, doc.edocument_number AS e_document_number,
  ${LACKS_E_DOCUMENT} AS lacks_e_document, doc.form_number,
  doc.external_ref`;

const UNPAID: readonly DocumentState[] = ["open", "partial", "overdue"];
const isOnly = (states: readonly string[], state: string): boolean =>
  states.every((asked) => asked === state);
const isUnpaidState = (state: string): boolean =>
  (UNPAID as readonly string[]).includes(state);
const isEveryUnpaid = (states: readonly string[]): boolean =>
  states.length === UNPAID.length &&
  UNPAID.every((state) => states.includes(state));
const IS_DEBT = `doc.type IN (${quoted(DEBT_TYPES)})`;
/** The documents the cari movements `lines` are the debts of, their own or one of their plan's. */
const documentsOf = (lines: string): string => `SELECT own.id
    FROM (${lines}) line CROSS JOIN commercialdocument_document own
    WHERE own.movement_id = line.id AND own.deleted_at IS NULL
  UNION SELECT pa.source_id FROM ${PLAN_LINES} AND pa.party_movement_id IN (${lines})`;
/** The types whose documents leave no debt of their own: they are issued, or invoiced later. */
const PLAIN_TYPES = TYPE_VALUES.filter((type) => !DEBT_TYPES.includes(type));
/** The types a document in one of `states` can only be of; null where it may be any. */
const typesIn = (states: readonly string[]): readonly string[] | null => {
  if (states.length === 0) return null;
  if (isOnly(states, "invoiced")) return DISPATCH_TYPES;
  return states.every((state) => state === "issued" || state === "invoiced")
    ? PLAIN_TYPES
    : null;
};
/** The documents with a debt still open that is not late: only they are open or paid in part. */
const notLate = (today: string): string =>
  `doc.id IN (${documentsOf(
    `SELECT movement_id AS id FROM party_open_item
    WHERE due_date IS NULL OR due_date >= '${today}'
    UNION ALL SELECT movement_id FROM ${MOVED_DEBT_SQL}`
  )})`;
/** What the tab "İptal ve iade" asks: the documents nothing is left of. */
const isVoidOrReturned = (states: readonly string[]): boolean =>
  states.length === 2 &&
  states.includes("cancelled") &&
  states.includes("returned");
/**
 * The documents in one of the states. The states a list opens with are read from the open debts
 * and the events; the others are worked out for each document.
 */
const inStates = (states: readonly string[], today: string): string => {
  if (states.length === 0) return "";
  if (isOnly(states, "draft")) return "doc.finalized_at IS NULL";
  if (isOnly(states, "cancelled"))
    return `doc.finalized_at IS NOT NULL AND doc.id IN (SELECT e2.document_id
      FROM commercialdocument_event e2 WHERE e2.kind IN ('cancelled', 'rejected'))`;
  if (isVoidOrReturned(states))
    return `(${inStates(["cancelled"], today)} OR ${inStates(["returned"], today)})`;
  if (isOnly(states, "paid") || isOnly(states, "returned"))
    // `+`: read from the newest, not by type, so that the first page is found at once. The few
    // given back are found by their returns.
    return `doc.finalized_at IS NOT NULL AND +${IS_DEBT} AND NOT ${DOCUMENT_VOID}
      AND ${
        isOnly(states, "paid")
          ? "NOT "
          : `doc.id IN (SELECT k.source_id
        FROM commercialdocument_document back JOIN commercialdocument_link k ON k.target_id = back.id
        WHERE back.type IN ('sales_return', 'purchase_return')) AND `
      }${DOCUMENT_RETURNED}
      AND NOT EXISTS (SELECT 1 FROM party_open_item left_open
        WHERE left_open.movement_id = doc.movement_id)
      AND NOT (${IS_PLANNED} AND EXISTS (SELECT 1 FROM party_open_item left_open
        WHERE left_open.movement_id IN (${planMovements("doc.id")})))`;
  const isUnpaid = isEveryUnpaid(states);
  const isLate = isOnly(states, "overdue");
  if (isLate || isUnpaid)
    return `${IS_DEBT} AND doc.id IN (${documentsOf(
      `SELECT id FROM (${DUE_LINE_SQL})${isLate ? ` WHERE due_date < '${today}'` : ""}`
    )})`;
  const known = quoted(
    DOCUMENT_STATES.map(({ value }) => value).filter((state) =>
      states.includes(state)
    )
  );
  const inState = `${stateSql(today)} IN (${known})`;
  return states.every(isUnpaidState) && !states.includes("overdue")
    ? `${IS_DEBT} AND ${notLate(today)} AND ${inState}`
    : inState;
};
/** Whether `inStates` works each document's state out, which reads its debt beside it. */
const isWorkedOut = (states: readonly string[]): boolean =>
  states.length > 0 &&
  !["draft", "cancelled", "paid", "returned", "overdue"].some((state) =>
    isOnly(states, state)
  ) &&
  !isEveryUnpaid(states) &&
  !isVoidOrReturned(states);
/** Past so many open debts the unpaid documents are looked for from the newest day on. */
const MANY_OPEN = 20_000;
const OPEN_DEBT_FROM = `party_open_item o
  CROSS JOIN party_movement m ON m.id = o.movement_id
  LEFT JOIN party_item_due d ON d.movement_id = o.movement_id AND d.deleted_at IS NULL`;
const isDebtDue = (isLate: boolean, today: string): string =>
  `${FALLS_DUE}${isLate ? ` AND ${DUE_DAY} < '${today}'` : ""}`;
const isPlanOpen = (isLate: boolean, today: string): string =>
  `(${IS_PLANNED} AND EXISTS (SELECT 1 FROM ${OPEN_DEBT_FROM}
    WHERE o.movement_id IN (${planMovements("doc.id")}) AND ${isDebtDue(isLate, today)}))`;
/**
 * The unpaid (or overdue) documents, asked of each document: the first page and a count that stops
 * are soon found in a book with many open debts, where gathering all of them is the slow part.
 */
const isOpenDebt = (isLate: boolean, today: string): string => `${IS_DEBT}
  AND (EXISTS (SELECT 1 FROM ${OPEN_DEBT_FROM}
    WHERE o.movement_id = doc.movement_id AND ${isDebtDue(isLate, today)})
  OR ${isPlanOpen(isLate, today)})`;
/**
 * The same documents walked from their debts: how many they are is known in a few of them. One
 * whose debt stands in a plan's lines is there once, however many of them are open.
 */
const openDocumentFrom = (isLate: boolean, today: string): string => `(
  SELECT doc.id FROM (${[DUE_OWN_DAY_SQL, DUE_REST_SQL]
    .map(
      (lines) =>
        `SELECT id FROM (${lines})${isLate ? ` WHERE due_date < '${today}'` : ""}`
    )
    .join(" UNION ALL ")}) line
    CROSS JOIN commercialdocument_document doc ON doc.movement_id = line.id
    WHERE doc.deleted_at IS NULL
  UNION ALL SELECT doc.id FROM commercialdocument_document doc
    WHERE doc.deleted_at IS NULL AND ${isPlanOpen(isLate, today)}) found
  CROSS JOIN commercialdocument_document doc ON doc.id = found.id`;
/** The orders of the list but the day's, each with the index it is walked in. */
const SORTS: Readonly<Record<string, { column: string; from: string }>> = {
  number: { column: "doc.number", from: documentsBy("number") },
  payable: { column: "doc.payable_amount", from: documentsBy("payable") },
};

/** Past so many documents a page in the order of the caris' names is walked from the caris. */
const MANY_DOCUMENTS = 10_000;
/** So many documents of a type are looked through sooner than the caris are walked for them. */
const FEW_OF_TYPE = 25_000;
/** The documents of the caris in the order of their names, no further than a page needs. */
const NAMED_FROM = `party_contact named
  CROSS JOIN party_account named_account ON named_account.contact_id = named.id
    AND named.deleted_at IS NULL AND named_account.deleted_at IS NULL
  CROSS JOIN commercialdocument_document doc ON doc.account_id = named_account.id`;
/** The documents `found`, each with its cari's name. */
const withNames = (found: string): string => `(${found} LIMIT -1) doc
  LEFT JOIN party_account named_account ON named_account.id = doc.account_id
    AND named_account.deleted_at IS NULL
  LEFT JOIN party_contact named ON named.id = named_account.contact_id
    AND named.deleted_at IS NULL`;

const nullable = (longest: number) =>
  z
    .string()
    .trim()
    .max(longest)
    .nullable()
    .default(null)
    .transform((text) => text || null);
const pct = z.number().int().min(0).max(10_000);
const rate = z.number().int().positive().nullable().default(null);
const reference = z.object({ type: IN.id, id: IN.id });

/** A line of a draft as the editor holds it; what is left out comes from the card. */
const lineInput = z.object({
  id: IN.id.optional(),
  item: reference.nullable().optional(),
  itemCode: z.string().max(60).nullable().optional(),
  description: z.string().max(500).optional(),
  quantity: z.number().int().min(0).max(1e13),
  unitCode: z.string().max(10).nullable().optional(),
  unitPrice: z.number().int().min(0).max(1e13).optional(),
  discountRates: z.array(pct).max(3).optional(),
  vatRate: pct.optional(),
  exemptionCode: z.string().max(10).nullable().optional(),
  withholding: z
    .object({ code: z.string().max(10) })
    .nullable()
    .optional(),
  stopajRate: pct.nullable().optional(),
  sourceLineId: IN.id.nullable().optional(),
  note: z.string().max(300).nullable().optional(),
});

const discountInput = z
  .union([z.object({ rate: pct }), z.object({ amount: IN.amount })])
  .nullable();
const draftInput = z.object({
  id: IN.id.nullable().default(null),
  version: IN.version.nullable().default(null),
  type: z.enum(TYPE_VALUES),
  date: IN.day,
  dueDate: IN.day.nullable().default(null),
  accountId: IN.id.nullable().default(null),
  currency: z.string().length(3).default(BASE_CURRENCY),
  rate,
  pricesIncludeVat: z.boolean().default(false),
  documentDiscount: discountInput.default(null),
  externalRef: nullable(60),
  // The supplier's VAT where it is not the one worked out, a rate each.
  vatCorrections: z
    .array(
      z.object({
        rate: pct,
        difference: z.number().int(),
        base: z.number().int(),
      })
    )
    .max(20)
    .default([]),
  note: nullable(500),
  shipment: z
    .object({
      plate: nullable(20),
      driverName: nullable(120),
      driverId: nullable(11),
      carrier: nullable(200),
    })
    .nullable()
    .default(null),
  lines: z.array(lineInput).max(500),
});

const cashInput = z.object({
  account: IN.id,
  amount: IN.amount,
  date: IN.day.optional(),
  method: z.enum(["cash", "wire_transfer", "card"]).default("cash"),
  place: IN.id.nullable().default(null),
  rate,
  description: IN.note,
  document: IN.id.nullable().default(null),
  discount: z.boolean().default(false),
  accept: IN.accept,
});

/** A quantity (`Qty4`) as a sentence says it. */
const quantityText = (quantity: number): string =>
  (quantity / 10_000).toLocaleString("tr-TR", { maximumFractionDigits: 4 });

/** `billing`: the invoices, dispatches and returns, and the money taken and paid for them. */
const billingModule = (
  world: BookkeepingWorld,
  { checkSupplierNumber, draftOf, issueWithin, moneyWithin }: BillingFaces
): OperationTable => {
  const {
    billingSchedule,
    clock,
    data,
    documents,
    invoices,
    item,
    operations,
    party,
    product,
    program,
    read,
    record,
    registry,
    settle,
    tasks,
    treasury,
    vatRate,
  } = world;

  const documentOf = (id: string): CommercialDocument =>
    documents.get(id) ??
    refuse("NOT_FOUND", "Belge bulunamadı.", { field: "id" });
  const discountReturns = createDiscountReturns(world);
  /**
   * The goods an issued document took below nothing, as a question; null when there was enough.
   * A card whose stock was never entered is not counted by the company: none is asked.
   */
  const shortageOf = (document: string): string | null => {
    const short = read.all<{ name: string; out: number; left: number }>(
      `SELECT p.name, SUM(m.quantity) AS out,
          (SELECT COALESCE(SUM(t.quantity), 0) FROM stock_item_total t WHERE t.variant_id = m.variant_id) AS left
        FROM commercialdocument_line line
        JOIN stock_movement m ON m.source_type = ? AND m.source_id = line.id AND m.direction = -1
        JOIN product_variant v ON v.id = m.variant_id JOIN product_product p ON p.id = v.product_id
        WHERE line.document_id = ? AND line.deleted_at IS NULL AND m.reverses_id IS NULL
          AND EXISTS (SELECT 1 FROM stock_movement e WHERE e.variant_id = m.variant_id AND e.direction = 1
            AND e.kind <> 'sales_return')
        GROUP BY m.variant_id HAVING left < 0 ORDER BY p.name`,
      LINE,
      document
    );
    return short.length === 0
      ? null
      : `${short
          .map(
            ({ left, name, out }) =>
              `${name}: stokta ${quantityText(left + out)} var, ${quantityText(out)} çıkıyor.`
          )
          .join(" ")} Yine de kesilsin mi?`;
  };
  const accountOf = (id: string): Account =>
    party.accounts.get(id as AccountId) ??
    refuse("NOT_FOUND", "Cari bulunamadı.", { field: "accountId" });

  /** Whether the open debts (those past their day) are more than are worth gathering. */
  const hasManyOpen = (isLate: boolean, today: string): boolean =>
    (
      read.one(
        `SELECT COUNT(*) AS open FROM (SELECT 1 FROM party_open_item o
          ${isLate ? `WHERE o.due_date < '${today}'` : ""} LIMIT ${String(MANY_OPEN + 1)})`
      ) as { open: number }
    ).open > MANY_OPEN;

  /** Whether the documents of the types asked for are few enough to be found and put in order. */
  const hasFewOf = (types: readonly string[]): boolean =>
    types.length > 0 &&
    (
      read.one(
        `SELECT COUNT(*) AS found FROM (SELECT 1 FROM commercialdocument_document doc
          WHERE doc.deleted_at IS NULL AND doc.type IN (${types.map(() => "?").join(", ")})
          LIMIT ${String(FEW_OF_TYPE + 1)})`,
        ...types
      ) as { found: number }
    ).found <= FEW_OF_TYPE;

  // --- Belge ------------------------------------------------------------------------------
  const service: RecordService = {
    list: ({ countLimit, filters, limit, offset, search, sort }) => {
      const today = clock.today();
      const states = (filters["state"] ?? []) as readonly string[];
      const way = sort.direction === "desc" ? "DESC" : "ASC";
      const order = SORTS[sort.field];
      const lacksNumber = filters["no-e-document"] === true;
      const found = documentSearchFilter(read, search);
      const isLate = isOnly(states, "overdue");
      const isUnpaidOnly = states.length > 0 && states.every(isUnpaidState);
      const isByAccount = filters["account"] !== undefined;
      const isAskedEach =
        isUnpaidOnly &&
        (isLate || isEveryUnpaid(states)) &&
        found === null &&
        !isByAccount &&
        hasManyOpen(isLate, today);
      const types = typesIn(states);
      const asked = (filters["type"] ?? []) as readonly string[];
      const ofTypes =
        types === null
          ? asked
          : types.filter((type) => asked.length === 0 || asked.includes(type));
      // A list that reads every document reads them in the index that holds what it asks.
      const isWhole =
        !isByAccount &&
        (isAskedEach ||
          found?.isNarrow === false ||
          (lacksNumber && states.length === 0));
      const whereOf = (state: string): Clause =>
        allOf([
          { sql: "doc.deleted_at IS NULL", params: [] },
          { sql: state, params: [] },
          found ?? { sql: "", params: [] },
          types === null
            ? inClause("doc.type", asked)
            : {
                sql: `doc.type IN (${quoted(ofTypes)})`,
                params: [],
              },
          inClause("doc.account_id", filters["account"]),
          rangeClause("doc.date", filters["date"] ?? {}),
          { sql: lacksNumber ? LACKS_E_DOCUMENT : "", params: [] },
        ]);
      // Days asked for are few documents already; without them the debts are the shorter way.
      const isCountedByDebt = isAskedEach && filters["date"] === undefined;
      // A long list is walked in its order; of a few documents all are found and put in it.
      const isWalked =
        order !== undefined &&
        found === null &&
        !isByAccount &&
        types === null &&
        (isAskedEach || !isUnpaidOnly);
      const joined = isWorkedOut(states) ? ` ${DOCUMENT_JOINS}` : "";
      const from = `${isWhole ? LISTED_FROM : DOCUMENT_TABLE}${joined}`;
      const where = whereOf(
        isAskedEach ? isOpenDebt(isLate, today) : inStates(states, today)
      );
      const query: Found = {
        select: "doc.id",
        from: isWalked ? `${order.from}${joined}` : from,
        where,
        orderBy:
          order === undefined
            ? `doc.date ${way}, doc.number ${way}, doc.id ${way}`
            : `${order.column} ${way}, doc.date DESC, doc.id`,
        offset,
        limit,
        total: isCountedByDebt
          ? {
              from: openDocumentFrom(isLate, today),
              where: whereOf(IS_DEBT),
            }
          : isUnpaidOnly && !isAskedEach
            ? "once"
            : isWalked
              ? { from, where }
              : undefined,
        ...(countLimit === undefined ? {} : { countLimit }),
        rows: (ids: readonly string[], marks: string) =>
          read.all(
            `SELECT ${documentSelect(today)} FROM ${DOCUMENT_FROM} WHERE doc.id IN (${marks})`,
            ...ids
          ),
      };
      if (sort.field !== "party_name") return readFound(data.db, query);
      // Only counted here: the newest document is the one soonest found.
      const { isTotalCapped = false, total } = readFound(data.db, {
        ...query,
        orderBy: "doc.date DESC, doc.number DESC, doc.id DESC",
        offset: 0,
        limit: 1,
      });
      if (total === 0) return { rows: [], total };
      const named = {
        ...query,
        total: { count: total, isCapped: isTotalCapped },
      };
      const byName = `named.name_sort ${way}, named.id ${way}, doc.date DESC, doc.id`;
      if ((isTotalCapped || total > MANY_DOCUMENTS) && !hasFewOf(ofTypes)) {
        const walked = readFound(data.db, {
          ...named,
          from: `${NAMED_FROM}${joined}`,
          orderBy: byName,
        });
        // Past the last cari stand the documents of none: that far the whole list is put in order.
        if (walked.rows.length === limit) return walked;
      }
      return readFound(data.db, {
        ...named,
        // Found first (`LIMIT -1`: SQLite keeps it apart), so that the names do not change how.
        from: withNames(
          `SELECT doc.id, doc.date, doc.account_id FROM ${query.from} WHERE ${query.where.sql}`
        ),
        where: { sql: "1", params: query.where.params },
        orderBy: `named.id IS NULL, ${byName}`,
      });
    },
    get: (id) =>
      read.one(
        `SELECT ${documentSelect(clock.today())} FROM ${DOCUMENT_FROM}
          WHERE doc.id = ? AND doc.deleted_at IS NULL`,
        id
      ) ?? null,
    save: ({ id, values, version }) => {
      if (id === null)
        refuse("INVALID", "Belge satırlarıyla yazılır: Faturalar › Yeni.");
      draftOf(id as string);
      return documents.updateDraft(id as string, version as number, {
        ...(values["date"] === undefined
          ? {}
          : { date: values["date"] as string }),
        ...(values["due_date"] === undefined
          ? {}
          : { dueDate: values["due_date"] as string | null }),
        ...(values["note"] === undefined
          ? {}
          : { note: values["note"] as string | null }),
      }).id;
    },
    remove: ({ id, version }) => {
      draftOf(id);
      // A late charge's invoice given up: its days may be charged again.
      billingSchedule.reverseCharges({
        document: { type: DOCUMENT_SOURCE, id },
      });
      documents.removeDraft(id, version);
    },
  };

  registry.statementSources.set(DOCUMENT_SOURCE, (documentId) => {
    const { given, names, number, type } = read.one<{
      type: string;
      number: string;
      given: string | null;
      names: string;
    }>(
      `SELECT doc.type, ${NUMBER} AS number, 'e-belge ' || doc.edocument_number AS given,
          (SELECT json_group_array(n.description) FROM (SELECT description FROM commercialdocument_line
            WHERE document_id = doc.id AND deleted_at IS NULL ORDER BY position) n) AS names
        FROM commercialdocument_document doc WHERE doc.id = ?`,
      documentId
    ) as { type: string; number: string; given: string | null; names: string };
    return {
      document: DOCUMENT_SOURCE,
      documentId,
      number,
      label: `${TYPE_LABELS.get(type) as string} ${number}${given === null ? "" : ` (${given})`}`,
      type: TYPE_LABELS.get(type) as string,
      description: [workText(names), given ?? ""]
        .filter((text) => text !== "")
        .join(" · "),
    };
  });
  registry.statementSources.set(DISCOUNT_RETURN, (documentId) => {
    const number = numberOf(documentOf(documentId));
    return {
      document: DOCUMENT_SOURCE,
      documentId,
      number,
      label: `${number} erken ödeme iskontosunun iadesi`,
      type: "İskonto iadesi",
      description: "Erken ödeme iskontosu geri alındı",
    };
  });
  registry.statementSources.set(
    TREASURY_RECORD_TYPES.movement,
    (documentId) => {
      const { description, kind, method, number } = read.one<{
        kind: string;
        number: string;
        method: string | null;
        description: string | null;
      }>(
        "SELECT kind, COALESCE(number, '') AS number, method, description FROM treasury_movement WHERE id = ?",
        documentId
      ) as {
        kind: string;
        number: string;
        method: string | null;
        description: string | null;
      };
      const type = MONEY_TEXTS.movementKinds[kind] as string;
      return {
        document: TREASURY_RECORD_TYPES.movement,
        documentId,
        number,
        label: `${type} ${number}`.trim(),
        type,
        description: [METHOD_WORDS.get(method), description]
          .filter(Boolean)
          .join(" · "),
      };
    }
  );
  registry.sources.push({
    module: "billing",
    find: (search, limit) => {
      // A word of a name is the cari's own hit; a number has a digit in it.
      const found = /\d/u.test(search)
        ? documentSearchFilter(read, search)
        : null;
      if (found === null) return [];
      return read
        .all<{ id: string; number: string; type: string; party: string }>(
          `SELECT doc.id, ${NUMBER} AS number, doc.type, COALESCE(doc.party_name, '') AS party
            FROM commercialdocument_document doc${
              found.isNarrow ? "" : " INDEXED BY bookkeeping_document_list_idx"
            }
            WHERE doc.deleted_at IS NULL AND doc.finalized_at IS NOT NULL AND ${found.sql}
              AND (doc.number LIKE ? OR doc.external_ref LIKE ? OR doc.edocument_number LIKE ?)
            ORDER BY doc.date DESC LIMIT ?`,
          ...found.params,
          ...Array.from({ length: 3 }, () => `%${search.trim()}%`),
          limit
        )
        .map(({ id, number, party: name, type }) =>
          hit(
            "document",
            id,
            number,
            [TYPE_LABELS.get(type), name].filter(Boolean).join(" · ")
          )
        );
    },
  });

  /** Nothing is given away beyond what the lines come to. */
  const checkDiscount = ({
    documentDiscountInput: discount,
    lines,
  }: CommercialDocument): void => {
    const most = lines.reduce(
      (sum, { grossAmount, lineDiscount }) => sum + grossAmount - lineDiscount,
      0
    );
    if (discount !== null && "amount" in discount && discount.amount > most)
      refuse("INVALID", "İskonto belgenin tutarını aşamaz.", {
        field: "discount",
      });
  };
  /** The day a document of the account falls due by the account's own rule. */
  const dueOf = (account: Account, date: string): string =>
    computeDueDate(date, account.dueRule);

  const paymentsOf = ({ direction, id }: CommercialDocument) => {
    const [own, other] =
      direction === "sales"
        ? (["debit_id", "credit_id"] as const)
        : (["credit_id", "debit_id"] as const);
    return read.all<{
      id: string;
      type: string;
      date: string;
      amount: number;
      number: string | null;
    }>(
      `SELECT m.source_id AS id, m.source_type AS type, m.date, SUM(a.amount) AS amount,
          COALESCE(t.number, c.number, NULLIF(m.description, '')) AS number
        FROM party_allocation a JOIN party_movement m ON m.id = a.${other}
        LEFT JOIN treasury_movement t ON t.id = m.source_id
        LEFT JOIN commercialdocument_document c ON c.id = m.source_id
        WHERE a.${own} IN (${DOCUMENT_MOVEMENTS})
          AND a.reversal_of IS NULL AND a.reversed_by IS NULL
        GROUP BY m.id ORDER BY m.date, m.id`,
      id,
      id
    );
  };
  /** The money that closed a document, each part with where it went in or out; a cheque is none. */
  const moneyOf = (
    document: CommercialDocument
  ): readonly (Pick<CashInput, "amount" | "method"> & {
    readonly place: string;
    readonly rate: number | null;
  })[] =>
    paymentsOf(document)
      .filter(({ type }) => type === TREASURY_RECORD_TYPES.movement)
      .map(({ amount, id }) => {
        const moved = treasury.getMovement(id as never);
        return {
          amount,
          place: moved.accountId,
          rate: moved.rate,
          method:
            moved.method === "card" || moved.method === "wire_transfer"
              ? moved.method
              : "cash",
        };
      });
  const goodsSource: GoodsSource = {
    read,
    vatOf: (card, use) => product.vat.resolve(card, use),
  };
  /** The VAT rate of each card on a document, by the variant its line names. */
  const cardRates = ({
    direction,
    lines,
  }: CommercialDocument): Readonly<Record<string, number>> =>
    Object.fromEntries(
      lines.flatMap(({ item: of }) => {
        const goods =
          of?.type === DOCUMENT_ITEM ? goodsOf(goodsSource, of.id) : null;
        return goods === null
          ? []
          : [
              [
                goods.variant,
                direction === "purchase"
                  ? goods.purchaseVatRate
                  : goods.vatRate,
              ],
            ];
      })
    );
  const saleStands = (id: string): boolean =>
    registry.standingSales.some((stands) => stands(id));
  const view = (id: string) => {
    const document = documentOf(id);
    const row = service.get(id) as Readonly<Record<string, unknown>>;
    const target = RETURN_TYPE[document.type];
    const isLive =
      document.storedStatus === "final" && row["state"] !== "cancelled";
    const paid = isLive ? moneyOf(document) : [];
    return {
      document,
      state: row["state"] as DocumentState,
      number: numberOf(document),
      typeLabel: TYPE_LABELS.get(document.type) as string,
      openAmount: row["open_amount"] as number,
      paid: (row["paid"] ?? 0) as number,
      // What the lines of a draft take again when an exemption is taken back.
      vat:
        document.storedStatus === "draft"
          ? { company: vatRate(), cards: cardRates(document) }
          : null,
      dueDate: row["due_date"] as string | null,
      // Its sale is a record of its own: cancelling the invoice takes back nothing else.
      keepsSale: isLive && saleStands(id),
      // A return is written from its invoice, and a standing sale invoices itself again.
      isCopyable:
        !saleStands(id) &&
        !Object.values(RETURN_TYPE).includes(document.type as DocumentType),
      nextType:
        isLive && row["state"] !== "invoiced"
          ? (NEXT_TYPE[document.type] ?? null)
          : null,
      isReturnable:
        isLive &&
        target !== undefined &&
        documents
          .remaining(id, target)
          .some(({ remaining }) => remaining !== 0),
      payments: isLive ? paymentsOf(document) : [],
      // What cancelling it asks about: the money that closed it, and where that is.
      paidMoney: paid.reduce((sum, { amount }) => sum + amount, 0),
      paidPlace: paid[0]?.place ?? null,
      links: documents.links(id).map(({ sourceId, targetId }) => {
        const other = documentOf(sourceId === id ? targetId : sourceId);
        return {
          id: other.id,
          label: TYPE_LABELS.get(other.type) as string,
          number: numberOf(other),
        };
      }),
      overLimitReason:
        documents.events(id).find(({ key }) => key === OVER_LIMIT_KEY)
          ?.reason ?? null,
    };
  };

  const convert = (
    ids: readonly string[],
    targetType: string,
    date: string
  ): { readonly id: string } => {
    const [first] = ids.map(documentOf) as [CommercialDocument];
    const draft = documents.convert(ids, targetType, {
      date,
      dueDate:
        first.accountId === null || !isOneOf(DEBT_TYPES, targetType)
          ? null
          : dueOf(accountOf(first.accountId), date),
    });
    return { id: draft.id };
  };

  /** One open task for each dispatch whose seven days are nearly over; closed once invoiced. */
  const scanUnbilled = (): {
    readonly opened: number;
    readonly closed: number;
  } => {
    const today = clock.today();
    const waiting = new Map(
      documents
        .uninvoicedDispatches({ asOf: today, direction: "sales" })
        .filter(({ daysOpen }) => daysOpen >= UNBILLED_AFTER)
        .map((dispatch) => [dispatch.documentId, dispatch])
    );
    const open = read.all<{ id: string; version: number; target: string }>(
      `SELECT id, version, target_id AS target FROM reminder_task
        WHERE kind = ? AND status = 'open' AND deleted_at IS NULL`,
      UNBILLED_TASK
    );
    let closed = 0;
    for (const { id, target, version } of open)
      if (!waiting.has(target)) {
        tasks.completeTask(id as never, version, "İrsaliye faturalandı.");
        closed += 1;
      }
    let opened = 0;
    for (const [id, { date, number, partyName }] of waiting) {
      const known = read.one(
        "SELECT 1 FROM reminder_task WHERE kind = ? AND target_type = ? AND target_id = ? AND deleted_at IS NULL",
        UNBILLED_TASK,
        DOCUMENT_SOURCE,
        id
      );
      if (known !== undefined) continue;
      tasks.addTask({
        title: `Faturası kesilecek irsaliye: ${[number, partyName].filter(Boolean).join(" · ")}`,
        kind: UNBILLED_TASK,
        target: { type: DOCUMENT_SOURCE, id },
        dueDate: addDays(date, INVOICE_WITHIN),
      });
      opened += 1;
    }
    return { opened, closed };
  };

  const one = z.object({ id: IN.id });
  return {
    ...record(
      DOCUMENT as never,
      withColumns(
        withColumns(service, documentColumns(world)),
        phoneColumns(world)
      )
    ),
    ...record(
      SERIES as never,
      seriesRecordService(documents, { types: TYPE_VALUES })
    ),
    ...operationTable(operations, "billing", {
      // What a new document starts with once its cari is picked.
      "billing.document.start": operation({
        input: z.object({
          type: z.enum(TYPE_VALUES),
          account: IN.id.nullable().default(null),
          date: IN.day.optional(),
        }),
        run: ({ account, date = clock.today(), type }) => {
          const owner = account === null ? null : accountOf(account);
          return {
            date,
            dueDate:
              owner === null || !isOneOf(DEBT_TYPES, type)
                ? null
                : dueOf(owner, date),
            currency: owner?.currency ?? BASE_CURRENCY,
            pricesIncludeVat: program.pricesIncludeVat,
            vatRate: vatRate(),
          };
        },
      }),
      "billing.document.write": operation({
        input: draftInput,
        undo: "Belge taslağı",
        run: ({ id, version, ...given }) => {
          const input = given as unknown as DraftInput;
          if (id !== null) draftOf(id);
          checkSupplierNumber(
            {
              type: input.type,
              accountId: input.accountId ?? null,
              externalRef: input.externalRef ?? null,
            },
            id
          );
          // A kept draft's type stays as it was made: `updateDraft` takes none.
          const draft =
            id === null
              ? documents.createDraft(input)
              : documents.updateDraft(
                  id,
                  version as number,
                  {
                    ...input,
                    type: undefined,
                  } as DraftPatch
                );
          checkDiscount(draft);
          return { id: draft.id, version: draft.version };
        },
      }),
      // Off the whole of a draft, from its own page and from the list: an amount or a share.
      "billing.document.discount": operation({
        input: z.object({ id: IN.id, discount: discountInput }),
        undo: "Belge iskontosu",
        run: ({ discount, id }) => {
          const saved = documents.updateDraft(id, draftOf(id).version, {
            documentDiscount: discount as DraftInput["documentDiscount"],
          });
          checkDiscount(saved);
          return { id: saved.id, version: saved.version };
        },
      }),
      "billing.document.view": operation({
        input: one,
        run: ({ id }) => view(id),
      }),
      "billing.document.convert": operation({
        input: z.object({
          ids: z.array(IN.id).min(1).max(200),
          date: IN.day.optional(),
        }),
        undo: "Belge taslağı",
        run: ({ date = clock.today(), ids }) => {
          const types = new Set(ids.map((id) => documentOf(id).type));
          const [type] = types;
          const target = NEXT_TYPE[type as string];
          if (types.size > 1 || target === undefined)
            return refuse(
              "INVALID",
              "Aynı türden irsaliyeleri seçin; faturası birlikte kesilir."
            );
          return convert(ids, target, date);
        },
      }),
      "billing.document.cancel": operation({
        input: z.object({
          id: IN.id,
          reason: IN.optionalReason,
          date: IN.day.optional(),
          /** The money paid for it was handed back; "kept": it stays on the cari's account. */
          money: z.enum(["returned", "kept"]).optional(),
          /** The till or the bank it was handed back from; none: the one it went in or out of. */
          place: IN.id.nullable().default(null),
          accept: IN.accept,
        }),
        // A document is taken back by its cancellation, which the books keep.
        write: true,
        run: ({ accept, date = clock.today(), id, money, place, reason }) => {
          if (saleStands(id)) {
            for (const { id: plan } of billingSchedule.listPlans({
              sourceType: DOCUMENT_SOURCE,
              sourceId: id,
              status: "active",
            }))
              documents.recordFollowUp(id, SALE_STANDS, plan);
            documents.cancel(id, { reason, date });
            return view(id);
          }
          const plans = billingSchedule.listPlans({
            sourceType: DOCUMENT_SOURCE,
            sourceId: id,
            status: "active",
          });
          // Said before anything is asked: no answer would let it be cancelled.
          if (
            plans.some(
              ({ id: plan }) => billingSchedule.getPlanStanding(plan).paid > 0
            )
          )
            refuse(
              "WRONG_STATUS",
              "Bu belge için para alınmış; önce tahsilatı geri alın ya da iade faturası kesin."
            );
          const paid = moneyOf(documentOf(id));
          if (paid.length > 0 && money === undefined)
            refuse(
              "INVALID",
              program.say(
                "Bu belge için alınmış ya da ödenmiş para var: geri verildi mi, cari hesabında mı kalsın?"
              ),
              { field: "money" }
            );
          // What was charged by it may be charged again; the discount on it is no discount now.
          billingSchedule.reverseCharges({
            document: { type: DOCUMENT_SOURCE, id },
            date,
          });
          billingSchedule.reverseCharges({
            chargeIds: billingSchedule
              .listCharges({
                baseType: DOCUMENT_SOURCE,
                baseId: id,
                kind: "discount",
              })
              .map((charge) => charge.id),
            date,
          });
          for (const plan of plans)
            billingSchedule.cancelPlan(plan.id, plan.version, reason, date);
          discountReturns.undo(id, date, reason);
          const { accountId, direction, number } = documents.cancel(id, {
            reason,
            date,
          });
          if (accountId !== null) settle(accountId);
          if (money === "returned" && accountId !== null) {
            const [first] = paid;
            const parts =
              place === null || first === undefined
                ? paid
                : [
                    {
                      ...first,
                      place,
                      amount: paid.reduce((sum, { amount }) => sum + amount, 0),
                    },
                  ];
            for (const { amount, method, place: from, rate } of parts)
              moneyWithin({
                // That it was handed back is said; that the till holds less is still asked.
                accept: ["over_debt", ...accept],
                way: direction === "sales" ? "out" : "in",
                account: accountId,
                amount,
                date,
                method,
                place: from,
                rate,
                // Only an issued document has money, and it has its number.
                description: `${number as string} iptali, geri verilen para`,
              });
          }
          return view(id);
        },
      }),
      // İptal et ve düzelt, Aynısını yeniden yaz: a new draft with the lines of another document.
      "billing.document.copy": operation({
        input: one,
        undo: "Belge taslağı",
        run: ({ id }) => {
          if (!view(id).isCopyable)
            refuse("WRONG_STATUS", "Bu belgenin aynısı buradan yazılmaz.");
          const { accountId, type, ...old } = documentOf(id);
          const date = clock.today();
          const draft = documents.createDraft({
            type,
            date,
            dueDate:
              accountId === null || !isOneOf(DEBT_TYPES, type)
                ? null
                : dueOf(accountOf(accountId), date),
            accountId,
            currency: old.currency,
            rate: old.rate,
            pricesIncludeVat: old.pricesIncludeVat,
            documentDiscount: old.documentDiscountInput,
            vatCorrections: old.vatCorrections,
            // The same paper of the supplier, once the wrong one is cancelled.
            externalRef: old.externalRef,
            note: old.note,
            shipment: old.shipment,
            lines: old.lines.map(copiedLine),
          });
          return { id: draft.id };
        },
      }),
      "billing.goods.find": operation({
        input: z.object({
          search: z.string().max(200).default(""),
          limit: z.number().int().min(1).max(50).default(20),
        }),
        run: ({ limit, search }) => {
          const { rows } = (
            registry.services.get(PRODUCT.id) as RecordService
          ).list({
            search,
            filters: {},
            sort: { field: "name", direction: "asc" },
            offset: 0,
            limit,
          });
          const onHand = item.onHand(rows.map(({ id }) => id) as never);
          return rows.map(({ id }) => {
            const goods = goodsOfProduct(goodsSource, id);
            return {
              ...goods,
              itemType: DOCUMENT_ITEM,
              onHand: goods.tracked
                ? (onHand.get(id as never) as number)
                : null,
            };
          });
        },
      }),
      "billing.invoice.issue": operation({
        input: z.object({
          id: IN.id,
          version: IN.version,
          reason: IN.note,
          accept: IN.accept,
        }),
        write: true,
        run: ({ accept, ...input }) => {
          const { date } = draftOf(input.id);
          ask(
            accept,
            "future_date",
            date > clock.today()
              ? `Belgenin tarihi ${formatDay(date)}; henüz gelmedi. Yine de kesilsin mi?`
              : null
          );
          const { document } = issueWithin(input);
          // Asked of what the issue did: refused, nothing of it stays.
          ask(accept, "over_stock", shortageOf(document.id));
          return { id: document.id, number: numberOf(document) };
        },
      }),
      "billing.invoice.return": operation({
        input: z.object({ id: IN.id, date: IN.day.optional() }),
        undo: "İade taslağı",
        run: ({ date = clock.today(), id }) => {
          const target = RETURN_TYPE[documentOf(id).type];
          return target === undefined
            ? refuse("WRONG_STATUS", "Bu belgenin iadesi kesilmez.")
            : convert([id], target, date);
        },
      }),
      "billing.invoice.eInvoice.check": operation({
        input: one,
        run: ({ id }) => invoices.check(id),
      }),
      "billing.invoice.eInvoice": operation({
        input: one,
        run: ({ id }) => invoices.file(id),
      }),
      "billing.invoice.eArchive.portal": operation({
        input: one,
        run: ({ id }) => invoices.portal(id),
      }),
      "billing.invoice.eDocument": operation({
        input: z.object({
          id: IN.id,
          number: nullable(40),
          uuid: nullable(40),
        }),
        undo: "e-Belge bilgisi",
        run: ({ id, ...numbers }) => {
          invoices.recordEDocument(id, numbers);
          return {};
        },
      }),
      "billing.invoice.formNo": operation({
        input: z.object({ id: IN.id, number: nullable(40) }),
        undo: "Matbu form no",
        run: ({ id, number }) => {
          documents.recordFormNumber(id, number);
          return {};
        },
      }),
      // The number of the e-İrsaliye or the printed sevk irsaliyesi the goods left with.
      "billing.dispatch.number": operation({
        input: z.object({ id: IN.id, number: nullable(40) }),
        undo: "İrsaliye numarası",
        run: ({ id, number }) => {
          documents.recordDispatchNumber(id, number);
          return {};
        },
      }),
      "billing.collect": operation({
        input: cashInput,
        // Taken back from the money's own page, by its counter-line.
        write: true,
        run: ({ date = clock.today(), ...input }) =>
          moneyWithin({ ...input, date, way: "in" }),
      }),
      "billing.pay": operation({
        input: cashInput,
        write: true,
        run: ({ date = clock.today(), ...input }) =>
          moneyWithin({ ...input, date, way: "out" }),
      }),
      // Hangi faturaya sayılsın: what an amount would close, the oldest debt first.
      "billing.allocate.preview": operation({
        input: z.object({
          account: IN.id,
          amount: IN.amount,
          way: z.enum(["in", "out"]).default("in"),
        }),
        run: ({ account, amount, way }) => {
          const { left, targets } = party.ledger.previewAllocation(
            accountOf(account).id,
            amount as Kurus,
            { side: way === "in" ? "debit" : "credit" }
          );
          return {
            left,
            targets: targets.map(({ amount: closed, movementId }) => {
              const { date, description, sourceId, sourceType } =
                party.ledger.get(movementId) as Movement;
              const named = registry.statementSources.get(
                sourceType as string
              )?.(sourceId as string, { id: movementId } as never);
              return {
                label: named?.label ?? description,
                date,
                amount: closed,
              };
            }),
          };
        },
      }),
      "billing.places": operation({
        input: z.object({ currency: z.string().length(3) }),
        run: ({ currency }) =>
          treasury
            .listAccounts()
            .filter(
              (each) =>
                each.currency === currency &&
                ["cash", "bank", "pos", "credit_card"].includes(each.kind)
            )
            .map(({ id, kind, name }) => ({
              id: id as TreasuryAccountId as string,
              kind,
              name,
            })),
      }),
      "billing.unbilled.scan": operation({
        input: IN.noInput,
        write: true,
        // Nobody wrote these: they do not stop a merge from being taken back.
        run: () => party.contacts.derived(scanUnbilled),
      }),
    }),
  };
};

export type { BillingFaces, CashInput, InvoicePlan };
export {
  billingModule,
  createBillingFaces,
  DOCUMENT_SOURCE,
  ensureSeries,
  numberOf,
  TYPE_LABELS,
};
