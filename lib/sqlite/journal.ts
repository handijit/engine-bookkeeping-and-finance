import type { CodeSource } from "@handijitcom/engine-bookkeeping-and-finance";

import { DISCOUNT_RETURN } from "./discount-returns";
import type { Reader } from "./kit";

/**
 * One line of a voucher in kuruş: a debit is above zero, a credit below. `source` says what its
 * accounting code is looked up by; `finer` is looked up first, when it has a code of its own.
 */
type Leg = {
  readonly source: CodeSource;
  readonly finer?: CodeSource;
  readonly amount: number;
  readonly party?: PartyOfLeg;
  /** The amount in the currency it was moved in, when that is not the lira. */
  readonly foreign?: { readonly amount: number; readonly currency: string };
};
type PartyOfLeg = {
  readonly code: string;
  readonly name: string;
  readonly taxNumber: string;
};
/** One event of the books; its legs add up to zero. */
type Voucher = {
  readonly date: string;
  readonly text: string;
  readonly reference: string;
  readonly legs: readonly Leg[];
};

type PartyLine = {
  readonly id: string;
  readonly date: string;
  readonly created_at: string;
  readonly amount: number;
  readonly own: number;
  readonly currency: string;
  readonly kind: string;
  readonly reversal_of: string | null;
  readonly reference: string;
  readonly description: string;
  readonly account_kind: string;
  readonly code: string;
  readonly name: string;
  readonly tax_number: string;
  readonly document: string | null;
  readonly document_type: string | null;
  readonly document_number: string | null;
  readonly cheque: string | null;
  readonly is_discount: number;
  /** The payment plan the line is of, when its invoice's debt was written day by day. */
  readonly plan: string | null;
};
/** An invoice whose debt a plan wrote; a sale that stood through a cancellation has several. */
type PlanInvoice = Pick<
  PartyLine,
  "account_kind" | "code" | "created_at" | "name" | "tax_number"
> & {
  readonly plan: string;
  readonly document: string;
  readonly document_type: string;
  readonly document_number: string;
  readonly date: string;
  readonly total: number;
  readonly cancelled_on: string | null;
  /** Its sale stood when it was cancelled: the cari went on owing. */
  readonly stood: number;
  /** It took the place of a cancelled one. */
  readonly is_again: number;
  /** The day the sale itself was taken back, this being the last of its invoices. */
  readonly dropped_on: string | null;
};
type MoneyLine = {
  readonly id: string;
  readonly date: string;
  readonly created_at: string;
  readonly amount: number;
  readonly own: number;
  readonly currency: string;
  readonly kind: string;
  readonly account_id: string;
  readonly reversal_of: string | null;
  readonly party_movement_id: string | null;
  readonly group_id: string | null;
  readonly category_id: string | null;
  readonly category_kind: string | null;
  readonly vat_rate: number | null;
  readonly vat: number;
  readonly words: string;
  readonly number: string;
  readonly cheque: string | null;
};
type GoodsLine = {
  readonly document_id: string;
  readonly vat_rate: number;
  readonly group_id: string | null;
  readonly net: number;
  readonly vat: number;
  readonly withheld: number;
  readonly stopaj: number;
};

const inBase = (amount: string, rate: string): string =>
  `CAST(ROUND(${amount} * ${rate} / 1000000.0) AS INTEGER)`;
/** What a cheque's own account is called among the other sources. */
const CHEQUE_CODE = `(CASE q.kind WHEN 'cheque' THEN 'cheque' ELSE 'note' END || '_' || q.direction)`;

/**
 * The month's lines of the cari ledger. The day's index says which they are, and they are read in
 * the order they lie in the table: in the index's own order a large month reads each page of the
 * table again and again.
 */
const PARTY_LINES = `SELECT m.id, m.date, m.created_at, m.kind, m.currency, m.reversal_of,
    CASE m.side WHEN 'debit' THEN m.amount_base ELSE -m.amount_base END AS amount,
    CASE m.side WHEN 'debit' THEN m.amount ELSE -m.amount END AS own,
    m.reference, m.description, c.kind AS account_kind, c.code, c.name,
    COALESCE(c.tax_number, '') AS tax_number,
    doc.id AS document, doc.type AS document_type,
    COALESCE(doc.external_ref, doc.number) AS document_number,
    ${CHEQUE_CODE} AS cheque,
    (m.source_type = '${DISCOUNT_RETURN}' OR EXISTS (SELECT 1 FROM billingschedule_charge g
      WHERE g.accrual_id = m.source_id AND g.kind = 'discount')) AS is_discount,
    plan.plan_id AS plan
  FROM party_movement m
  JOIN party_account a ON a.id = m.account_id
  JOIN party_contact c ON c.id = a.contact_id
  LEFT JOIN billingschedule_accrual plan ON m.source_type = 'billingschedule.accrual'
    AND plan.id = m.source_id AND plan.plan_id IS NOT NULL
    AND plan.source_type = 'commercialdocument.document'
  LEFT JOIN commercialdocument_document doc ON doc.id = CASE m.source_type
    WHEN 'commercialdocument.document' THEN m.source_id ELSE plan.source_id END
  LEFT JOIN treasury_cheque_event e
    ON m.source_type = 'treasury.cheque_event' AND e.id = m.source_id
  LEFT JOIN treasury_cheque q ON q.id = e.cheque_id
  LEFT JOIN party_movement first ON first.id = m.reversal_of
  WHERE m.deleted_at IS NULL AND m.rowid IN (SELECT day.rowid
      FROM party_movement day INDEXED BY bookkeeping_movement_day_idx
      WHERE day.date BETWEEN ? AND ?)
    AND COALESCE(first.origin, m.origin) <> 'opening'
  ORDER BY m.date, m.created_at, m.id`;

/** The follow-up an invoice cancelled apart from its sale is marked with; its note is the plan. */
const SALE_STANDS = "sale-stands";
const STOOD = `EXISTS (SELECT 1 FROM commercialdocument_event s WHERE s.document_id = doc.id
  AND s.kind = 'follow_up' AND s.event_key = '${SALE_STANDS}')`;
const PLAN_INVOICES = `SELECT * FROM (SELECT pair.plan, doc.id AS document, doc.type AS document_type,
    doc.number AS document_number, doc.date, doc.created_at, doc.payable_base AS total,
    c.kind AS account_kind, c.code, c.name, COALESCE(c.tax_number, '') AS tax_number,
    (SELECT e.date FROM commercialdocument_event e WHERE e.document_id = doc.id
      AND e.kind IN ('cancelled', 'rejected')) AS cancelled_on,
    ${STOOD} AS stood,
    ROW_NUMBER() OVER (PARTITION BY pair.plan ORDER BY doc.finalized_at, doc.id) > 1 AS is_again,
    CASE WHEN plan.status = 'cancelled' AND plan.source_id = doc.id AND ${STOOD}
      THEN (SELECT MAX(line.date) FROM billingschedule_accrual line
        WHERE line.plan_id = plan.id AND line.reversal_of IS NOT NULL) END AS dropped_on
  FROM (SELECT id AS plan, source_id AS document FROM billingschedule_plan
      WHERE source_type = 'commercialdocument.document' AND deleted_at IS NULL
    UNION SELECT reason, document_id FROM commercialdocument_event
      WHERE kind = 'follow_up' AND event_key = '${SALE_STANDS}') pair
  JOIN billingschedule_plan plan ON plan.id = pair.plan
  JOIN commercialdocument_document doc ON doc.id = pair.document
  JOIN party_account a ON a.id = doc.account_id
  JOIN party_contact c ON c.id = a.contact_id)
  WHERE date BETWEEN ?1 AND ?2 OR cancelled_on BETWEEN ?1 AND ?2 OR dropped_on BETWEEN ?1 AND ?2`;

const MONEY_LINES = `SELECT m.id, m.date, m.created_at, m.kind, m.currency, m.account_id,
    m.amount_base AS amount, m.amount AS own, m.reversal_of, m.party_movement_id, m.group_id,
    m.category_id, k.kind AS category_kind, m.vat_rate, ${inBase("COALESCE(m.vat_amount, 0)", "m.rate")} AS vat,
    COALESCE(NULLIF(m.description, ''), m.party_name, '') AS words,
    COALESCE(m.document_ref, m.number, '') AS number, ${CHEQUE_CODE} AS cheque
  FROM treasury_movement m
  LEFT JOIN treasury_cheque q ON q.id = m.cheque_id
  LEFT JOIN treasury_category k ON k.id = m.category_id
  LEFT JOIN treasury_movement first ON first.id = m.reversal_of
  WHERE m.deleted_at IS NULL AND m.date BETWEEN ? AND ?
    AND COALESCE(first.kind, m.kind) <> 'opening'
  ORDER BY m.date, m.created_at, m.id`;

const RATE = "COALESCE(doc.rate, 1000000)";
/**
 * The lines of the documents that wrote a cari's account in the period, by rate and group. The day's
 * index is named: by the source's one every document's debt of all years is read for its day.
 */
const GOODS_LINES = `SELECT l.document_id, l.vat_rate, p.group_id,
    ${inBase("SUM(l.base_amount + l.otv_amount + l.other_tax_amount)", RATE)} AS net,
    ${inBase("SUM(l.vat_amount)", RATE)} AS vat,
    ${inBase("SUM(l.withholding_amount)", RATE)} AS withheld,
    ${inBase("SUM(l.stopaj_amount)", RATE)} AS stopaj
  FROM commercialdocument_line l
  JOIN commercialdocument_document doc ON doc.id = l.document_id
  LEFT JOIN product_variant v ON l.item_type = 'product.variant' AND v.id = l.item_id
  LEFT JOIN product_product p ON p.id = v.product_id
  WHERE l.deleted_at IS NULL AND l.document_id IN (SELECT m.source_id
    FROM party_movement m INDEXED BY bookkeeping_movement_day_idx
    WHERE m.source_type = 'commercialdocument.document' AND m.date BETWEEN ? AND ?
    UNION SELECT value FROM json_each(?))
  GROUP BY l.document_id, l.vat_rate, p.group_id
  ORDER BY l.document_id, MIN(l.position)`;

const SALES: readonly string[] = ["sales_invoice", "freelance_receipt"];
const RETURNS: readonly string[] = ["sales_return", "purchase_return"];

/** The documents whose VAT the company owes; the others' it takes off. */
const VAT_CREDITED: readonly string[] = [...SALES, "purchase_return"];

const other = (code: string): CodeSource => ({
  type: "other",
  code,
  side: "both",
});
const sumOf = (legs: readonly Leg[]): number =>
  legs.reduce((sum, { amount }) => sum + amount, 0);

const foreignOf = ({
  currency,
  own,
}: {
  readonly currency: string;
  readonly own: number;
}): Pick<Leg, "foreign"> =>
  currency === "TRY" ? {} : { foreign: { amount: own, currency } };

const partyLeg = (line: PartyLine): Leg => ({
  source: { type: "party_kind", code: line.account_kind, side: "both" },
  amount: line.amount,
  party: { code: line.code, name: line.name, taxNumber: line.tax_number },
  ...foreignOf(line),
});
const moneyLeg = (line: MoneyLine): Leg => ({
  source: { type: "treasury_account", code: line.account_id, side: "both" },
  amount: line.amount,
  ...foreignOf(line),
});

/**
 * What a document's debt is made of: its goods, its VAT and what is withheld. The seller of a
 * withheld sale owes only the VAT that was not withheld; the buyer owes the rest itself.
 */
const documentLegs = (
  line: PartyLine,
  goods: readonly GoodsLine[]
): readonly Leg[] => {
  const type = line.document_type as string;
  const isSale = SALES.includes(type) || type === "sales_return";
  // The debt of a sale is a debit: its goods stand against it. A return and a taking back turn
  // every amount, never the account it is written to.
  const sign = line.amount > 0 ? -1 : 1;
  const legs: Leg[] = [];
  const add = (
    source: CodeSource,
    amount: number,
    finer?: CodeSource
  ): void => {
    if (amount !== 0)
      legs.push({ source, amount, ...(finer === undefined ? {} : { finer }) });
  };
  const own: CodeSource = { type: "document_type", code: type, side: "both" };
  for (const {
    group_id: group,
    net,
    stopaj,
    vat,
    vat_rate,
    withheld,
  } of goods) {
    add(
      own,
      sign * net,
      group === null || RETURNS.includes(type)
        ? undefined
        : {
            type: "product_group",
            code: group,
            side: isSale ? "credit" : "debit",
          }
    );
    add(
      {
        type: "vat_rate",
        code: String(vat_rate),
        side: VAT_CREDITED.includes(type) ? "credit" : "debit",
      },
      sign * (isSale ? vat - withheld : vat)
    );
    if (!isSale)
      add({ type: "withholding", code: "vat", side: "both" }, -sign * withheld);
    add(
      {
        type: "withholding",
        code: "stopaj",
        side: isSale ? "debit" : "credit",
      },
      -sign * stopaj
    );
  }
  // Each part is rounded to the kuruş on its own; the goods carry what is left of it.
  add(own, -(line.amount + sumOf(legs)));
  return legs;
};

/** What a line of a cari's account stands against, when no money and no document does. */
const againstParty = (line: PartyLine): CodeSource => {
  const { amount, cheque, is_discount: isDiscount, kind } = line;
  if (cheque !== null) return other(cheque);
  if (isDiscount === 1) return other("discount_given");
  if (kind === "fx_difference")
    return other(amount < 0 ? "fx_loss" : "fx_gain");
  return other("manual");
};

/** What a line of the till or the bank stands against, when it is nobody's. */
const againstMoney = (line: MoneyLine): readonly Leg[] => {
  const { amount, category_id: category, cheque, kind, vat, vat_rate } = line;
  if (category !== null) {
    const isIncome = line.category_kind === "income";
    const taxed = amount > 0 ? -vat : vat;
    return [
      {
        source: { type: "category", code: category, side: "both" },
        amount: -amount - taxed,
      },
      ...(taxed === 0
        ? []
        : [
            {
              source: {
                type: "vat_rate" as const,
                code: String(vat_rate),
                side: isIncome ? ("credit" as const) : ("debit" as const),
              },
              amount: taxed,
            },
          ]),
    ];
  }
  if (cheque !== null && kind !== "bank_charge")
    return [{ source: other(cheque), amount: -amount }];
  const code =
    kind === "count_difference"
      ? amount < 0
        ? "count_short"
        : "count_over"
      : kind === "bank_charge"
        ? "bank_charge"
        : "manual";
  return [{ source: other(code), amount: -amount }];
};

const groupedBy = <T>(
  rows: readonly T[],
  keyOf: (row: T) => string
): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [row]);
    else group.push(row);
  }
  return groups;
};

/**
 * An invoice paid by a plan stands in the cari's ledger as the plan's lines. The books see it
 * whole on its day and on the day it is cancelled. While its sale stands without an invoice the
 * cari goes on owing, for goods not invoiced yet; the next invoice, or the sale's own
 * cancellation, ends that. What else a day's lines come to is what a change of the plan added or
 * took off; a line only moved to another day is none.
 */
const wholeInvoices = (
  lines: readonly PartyLine[],
  invoices: readonly PlanInvoice[],
  isAsked: (day: string) => boolean
): readonly PartyLine[] => {
  type Day = {
    ledger: number;
    whole: number;
    held: number;
    isDropped: boolean;
  };
  const days = new Map<string, Day & { readonly line: PartyLine }>();
  const dayOf = (line: PartyLine): Day => {
    const key = `${line.plan as string}:${line.date}`;
    const known = days.get(key);
    if (known !== undefined) return known;
    const day = { ledger: 0, whole: 0, held: 0, isDropped: false, line };
    days.set(key, day);
    return day;
  };
  for (const line of lines) dayOf(line).ledger += line.amount;
  const found: PartyLine[] = [];
  for (const invoice of invoices) {
    const { cancelled_on: cancelled, dropped_on: dropped, total } = invoice;
    const id = `${invoice.plan}:${invoice.document}`;
    const on = (date: string, amount: number, isBack: boolean): PartyLine => ({
      ...invoice,
      id: `${id}:${isBack ? "cancelled" : "invoice"}`,
      date,
      amount,
      own: amount,
      currency: "TRY",
      kind: "invoice",
      reversal_of: isBack ? `${id}:invoice` : null,
      reference: invoice.document_number,
      description: "",
      cheque: null,
      is_discount: 0,
    });
    const write = (line: PartyLine, held: number): void => {
      if (!isAsked(line.date)) return;
      found.push(line);
      const day = dayOf(line);
      day.whole += line.amount;
      day.held += held;
    };
    write(on(invoice.date, total, false), invoice.is_again === 1 ? -total : 0);
    if (cancelled !== null)
      write(on(cancelled, -total, true), invoice.stood === 1 ? total : 0);
    if (dropped !== null && isAsked(dropped)) {
      const day = dayOf(on(dropped, -total, true));
      day.held -= total;
      day.isDropped = true;
    }
  }
  return [
    ...found,
    ...[...days].flatMap(([key, { held, isDropped, ledger, line, whole }]) => {
      const rest = ledger - whole - held;
      const part = (id: string, amount: number, isDiscount: boolean) =>
        amount === 0
          ? []
          : [
              {
                ...line,
                id: `${key}:${id}`,
                amount,
                own: amount,
                reversal_of: null,
                document: null,
                is_discount: isDiscount ? 1 : 0,
              },
            ];
      return [
        ...part("held", held, false),
        ...part("rest", rest, rest < 0 || isDropped),
      ];
    }),
  ];
};

/** Whether two events leave nothing behind. */
const isUndone = (one: readonly Leg[], two: readonly Leg[]): boolean => {
  const left = new Map<string, number>();
  for (const { amount, party, source } of [...one, ...two]) {
    const key = `${source.type}|${source.code}|${party?.code ?? ""}`;
    left.set(key, (left.get(key) ?? 0) + amount);
  }
  return [...left.values()].every((amount) => amount === 0);
};

/**
 * The books of a period as vouchers: every line of the cari ledger and of the tills and banks
 * stands in exactly one, against what it was for. A payment and a transfer have one value in lira
 * on both sides, so nothing is left between them. The balances the program was opened with are
 * the accountant's own, and an event taken back in the same period never was.
 */
const readJournal = (
  read: Reader,
  { from, to }: { readonly from: string; readonly to: string }
): readonly Voucher[] => {
  const written = read.all<PartyLine>(PARTY_LINES, from, to);
  const planned = read.all<PlanInvoice>(PLAN_INVOICES, from, to);
  const parties = [
    ...written.filter(({ plan }) => plan === null),
    ...wholeInvoices(
      written.filter(({ plan }) => plan !== null),
      planned,
      (day) => day >= from && day <= to
    ),
  ];
  const moneys = read.all<MoneyLine>(MONEY_LINES, from, to);
  const goods = groupedBy(
    read.all<GoodsLine>(
      GOODS_LINES,
      from,
      to,
      JSON.stringify(planned.map(({ document }) => document))
    ),
    ({ document_id: document }) => document
  );
  const moneyOf = groupedBy(
    moneys.filter(({ party_movement_id: of }) => of !== null),
    ({ party_movement_id: of }) => of as string
  );
  type Event = Voucher & {
    readonly id: string;
    readonly reversalOf: string | null;
    readonly order: string;
  };
  const events: Event[] = [];
  const placed = new Set<string>();
  for (const line of parties) {
    const paid = moneyOf.get(line.id) ?? [];
    for (const { id } of paid) placed.add(id);
    events.push({
      id: line.id,
      reversalOf: line.reversal_of,
      order: `${line.date}${line.created_at}${line.id}`,
      date: line.date,
      text: line.description || line.name,
      reference: line.document_number ?? line.reference,
      legs: [
        partyLeg(line),
        ...paid.map(moneyLeg),
        ...(line.document !== null
          ? documentLegs(line, goods.get(line.document) as GoodsLine[])
          : paid.length > 0
            ? []
            : [{ source: againstParty(line), amount: -line.amount }]),
      ],
    });
  }
  const rest = moneys.filter(({ id }) => !placed.has(id));
  for (const lines of groupedBy(
    rest,
    ({ group_id: group, id }) => group ?? id
  ).values()) {
    const [line] = lines as [MoneyLine, ...MoneyLine[]];
    events.push({
      id: line.id,
      reversalOf: line.reversal_of,
      order: `${line.date}${line.created_at}${line.id}`,
      date: line.date,
      text: line.words,
      reference: line.number,
      legs: [
        ...lines.map(moneyLeg),
        ...(lines.length > 1 ? [] : againstMoney(line)),
      ],
    });
  }
  const byId = new Map(events.map((event) => [event.id, event]));
  const gone = new Set<string>();
  for (const { id, legs, reversalOf } of events) {
    const first = byId.get(reversalOf ?? "");
    if (first === undefined || !isUndone(first.legs, legs)) continue;
    gone.add(id);
    gone.add(first.id);
  }
  return events
    .filter(({ id }) => !gone.has(id))
    .sort((one, two) => (one.order < two.order ? -1 : 1));
};

export type { Leg, Voucher };
export { readJournal, SALE_STANDS };
