import {
  auditPartyMerge,
  findPartyReferences,
} from "@handijitcom/domain-party/testing";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { describe, expect, it } from "vitest";
import { openBooks } from "../support/books";

/** What wrote a row is a document or a plan of the engine, never a card. */
const SOURCES = [
  "billingschedule_accrual.source_id",
  "billingschedule_charge.base_id",
  "billingschedule_due_override.source_id",
  "billingschedule_plan.source_id",
  "billingschedule_schedule.source_id",
  "bookkeeping_due_item.source_id",
  "commercialdocument_document.origin_id",
  "commercialdocument_line.origin_id",
  "stock_reservation.source_id",
  "treasury_deposit.source_id",
  "treasury_expected_receipt.source_id",
  "treasury_movement.source_id",
];

/** The columns a merge leaves as they are, each with why. */
const EXEMPT = {
  ...Object.fromEntries(
    SOURCES.map((column) => [column, "the document that wrote it, not a card"])
  ),
  "print_job.source_id": "the queue's history names the paper printed",
  "access_scope_assignment.value_id": "the programs have no users",
  "treasury_account.owner_id": "a till is the company's own, never a card's",
};

describe("two cards made one", () => {
  it("moves every column that names a card, in every module of the chain", () => {
    const seen: BookkeepingWorld[] = [];
    openBooks({
      sector: {
        operations: (world) => {
          seen.push(world);
          return {};
        },
      },
    });
    const { data, party } = seen[0] as BookkeepingWorld;
    const audit = auditPartyMerge({
      data,
      party,
      exempt: EXEMPT,
    });
    expect(audit.problems).toEqual([]);
    expect(audit.checked.length).toBeGreaterThan(20);
  });

  it("leaves one card with everything both had", () => {
    let engine: BookkeepingWorld | undefined;
    const books = openBooks({
      sector: {
        operations: (world) => {
          engine = world;
          return {};
        },
      },
    });
    const keep = books.account("Yılmaz Ticaret", {
      phone: "0532 111 22 33",
      opening_balance: 100_000,
    });
    const gone = books.account("Yılmaz Tic.", {
      phone: "0532 111 22 33",
      opening_balance: 50_000,
    });
    expect(
      books.call("party.duplicates.find", {
        name: "YILMAZ TİC",
        phone: "05321112233",
        exclude: gone.id,
      })
    ).toMatchObject([{ id: keep.id, name: "Yılmaz Ticaret" }]);

    books.entry(gone, 25_000, { description: "Mal" });
    books.entry(gone, 60_000, { side: "credit" });
    books.save("party.promise", {
      account: gone.id,
      promised_on: "2026-12-24",
      amount: 10_000,
    });
    books.call("party.note.add", { account: gone.id, text: "Sabah aransın" });
    books.save("party.letter", { account: gone.id, as_of: "2026-12-22" });
    books.call("reminders.task.add", {
      title: "Ara",
      due_date: "2026-12-23",
      target: { type: "party.account", id: gone.id },
    });

    const contact = String(books.state(gone)["contact"]);
    expect(
      books.call("party.duplicates.merge", {
        keep: keep.id,
        merge: gone.id,
        reason: "Aynı firma",
      })
    ).toEqual({ account: keep.id, name: "Yılmaz Ticaret" });

    expect(books.state(keep)).toMatchObject({ balance: 115_000 });
    expect(
      books.list("party.promise", { filters: { account: [keep.id] } })
    ).toHaveLength(1);
    expect(
      books.list("party.letter", { filters: { account: [keep.id] } })
    ).toHaveLength(1);
    expect(
      books.call("party.account.notes", { account: keep.id })
    ).toHaveLength(1);
    expect(books.list("party.account")).toHaveLength(1);
    const { db } = (engine as BookkeepingWorld).data;
    expect(findPartyReferences(db, gone.id)).toEqual([]);
    expect(findPartyReferences(db, contact)).toEqual([]);
  });

  it("asks for two different cards", () => {
    const books = openBooks();
    const { id } = books.account("Tek");
    expect(
      books.refused("party.duplicates.merge", { keep: id, merge: id })
    ).toMatchObject({ code: "INVALID", fields: [{ field: "merge" }] });
  });
});
