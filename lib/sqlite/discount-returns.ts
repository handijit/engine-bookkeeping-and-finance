import { asKurus } from "@handijitcom/decimal";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import type {
  AccountId,
  Movement,
  MovementId,
} from "@handijitcom/domain-party";
import { DOCUMENT_VOID } from "@handijitcom/engine-bookkeeping-and-finance";

import type { BookkeepingWorld } from "./world";

const DOCUMENT = "commercialdocument.document";
/** The source of the line that takes a discount back: its id is the return's. */
const DISCOUNT_RETURN = "bookkeeping.discount_return";
const RETURN = "sales_return";

/**
 * What was given off an invoice (`doc`) for being paid early: the discounts on its debt or on the
 * lines of its plan, and what a change of its plan took off.
 */
const GIVEN = `(SELECT COALESCE(SUM(g.amount), 0) FROM billingschedule_charge g
    WHERE g.kind = 'discount' AND g.status = 'active' AND g.deleted_at IS NULL
      AND (g.base_id = doc.id OR g.base_id IN (SELECT i.id FROM billingschedule_installment i
        JOIN billingschedule_plan p ON p.id = i.plan_id
        WHERE p.source_type = '${DOCUMENT}' AND p.source_id = doc.id)))
  + (SELECT MAX(0, -COALESCE(SUM(c.difference), 0)) FROM billingschedule_plan_change c
    JOIN billingschedule_plan p ON p.id = c.plan_id
    WHERE p.source_type = '${DOCUMENT}' AND p.source_id = doc.id AND c.status = 'active')`;

/** The returns (`doc`) that stand of an invoice. */
const RETURNS_OF = `doc.type = '${RETURN}' AND doc.finalized_at IS NOT NULL
  AND doc.deleted_at IS NULL AND NOT ${DOCUMENT_VOID}
  AND doc.id IN (SELECT t.document_id FROM commercialdocument_line t
    JOIN commercialdocument_line s ON s.id = t.source_line_id
    WHERE s.document_id = ? AND t.deleted_at IS NULL)`;

type DiscountReturns = {
  /** Takes the return's share of the discount its invoice was given back from what it credits. */
  readonly take: (back: string, credit: Movement) => void;
  /** Gives it again: the return is cancelled. */
  readonly undo: (back: string, date: string, reason: string) => void;
  /** Runs what takes a payment back; what its discount's returns took follows what is left of it. */
  readonly follow: <T>(payment: MovementId, run: () => T) => T;
};

/**
 * The early payment discount of goods that come back. A return is written with the invoice's own
 * prices, so without this the customer would be owed more than was paid for them.
 */
const createDiscountReturns = ({
  billingSchedule,
  clock,
  documents,
  party,
  read,
}: BookkeepingWorld): DiscountReturns => {
  const givenOn = (invoice: string): number =>
    (
      read.one<{ given: number }>(
        `SELECT ${GIVEN} AS given FROM commercialdocument_document doc WHERE doc.id = ?`,
        invoice
      ) as { given: number }
    ).given;
  const invoiceOf = (back: string): string | null =>
    documents.links(back).find(({ targetId }) => targetId === back)?.sourceId ??
    null;
  const takenBy = (back: string): Movement | null =>
    party.ledger.findBySource(DISCOUNT_RETURN, back);
  const post = (
    credit: Movement,
    back: string,
    amount: number,
    date: string
  ): Movement =>
    party.ledger.post({
      accountId: credit.accountId,
      date,
      dueDate: date,
      kind: "charge",
      side: "debit",
      amount: asKurus(amount),
      ...(credit.currency === "TRY"
        ? {}
        : { rate: credit.rate, rateDate: credit.rateDate }),
      sourceType: DISCOUNT_RETURN,
      sourceId: back,
      reference: credit.reference,
      description: `${credit.reference} erken ödeme iskontosunun iadesi`,
    });
  return {
    take: (back, credit) => {
      const invoice = invoiceOf(back);
      if (invoice === null) return;
      const { total } = read.one<{ total: number }>(
        `SELECT COALESCE(m.amount, doc.payable_amount) AS total
          FROM commercialdocument_document doc
          LEFT JOIN party_movement m ON m.id = doc.movement_id WHERE doc.id = ?`,
        invoice
      ) as { total: number };
      const earlier = read
        .all<{ id: string; amount: number }>(
          `SELECT doc.id, m.amount FROM commercialdocument_document doc
            JOIN party_movement m ON m.id = doc.movement_id WHERE ${RETURNS_OF}`,
          invoice
        )
        .filter(({ id }) => id !== back);
      const taken = earlier.reduce(
        (sum, { id }) => sum + (takenBy(id)?.amount ?? 0),
        0
      );
      // Each return takes its share of what the ones before it left, so no kuruş is lost between
      // them; the one after which nothing is left to return takes all of it.
      const left = Math.max(0, givenOn(invoice) - taken);
      const kept = total - earlier.reduce((sum, { amount }) => sum + amount, 0);
      const isLast = documents
        .remaining(invoice, RETURN)
        .every(({ remaining }) => remaining === 0);
      const share = isLast
        ? left
        : Math.round((left * credit.amount) / Math.max(kept, credit.amount));
      const amount = Math.min(share, credit.amount);
      if (amount === 0) return;
      const debt = post(credit, back, amount, credit.date);
      party.ledger.allocate(debt.id, credit.id, asKurus(amount));
    },
    undo: (back, date, reason) => {
      const debt = takenBy(back);
      if (debt !== null) party.ledger.reverse(debt.id, { date, reason });
    },
    follow: (payment, run) => {
      const discounts = billingSchedule.listCharges({
        paymentId: payment,
        kind: "discount",
        status: "active",
      });
      const [first] = discounts;
      if (first === undefined) return run();
      const before = read
        .all<{ back: string }>(
          `SELECT source_id AS back FROM party_movement WHERE account_id = ?
            AND source_type = ? AND reversal_of IS NULL AND reversed_by IS NULL`,
          first.accountId as AccountId,
          DISCOUNT_RETURN
        )
        .map(({ back }) => {
          const invoice = invoiceOf(back) as string;
          return { back, invoice, given: givenOn(invoice) };
        });
      const done = run();
      for (const { back, given, invoice } of before) {
        const now = givenOn(invoice);
        if (now === given) continue;
        const debt = takenBy(back) as Movement;
        const amount = Math.round((debt.amount * now) / given);
        party.ledger.reverse(debt.id, {
          date: clock.today(),
          reason: "Tahsilat geri alındı",
        });
        if (amount > 0)
          post(
            party.ledger.get(
              (documents.get(back) as CommercialDocument)
                .movementId as MovementId
            ) as Movement,
            back,
            amount,
            // The return's own month may be closed: what changes today is written today.
            clock.today()
          );
      }
      return done;
    },
  };
};

export type { DiscountReturns };
export { createDiscountReturns, DISCOUNT_RETURN };
