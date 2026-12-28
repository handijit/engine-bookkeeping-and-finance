// A paper tells its own job: what the cari owed before it is on the account statement only.
import { describe, expect, it } from "vitest";

import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { SAMPLE } from "../../host/sample";
import { openBooks } from "../support/books";
import { asKeptBefore } from "../support/kept-print";

/** Every record of each paper the other side is given. */
const PAPERS: Readonly<Record<string, string>> = {
  invoice:
    "SELECT id FROM commercialdocument_document WHERE type LIKE '%invoice'",
  despatch:
    "SELECT id FROM commercialdocument_document WHERE type LIKE '%dispatch%'",
  proforma:
    "SELECT id FROM commercialdocument_document WHERE type IN ('quote', 'proforma')",
  receipt:
    "SELECT id FROM treasury_movement WHERE kind IN ('collection', 'payment') AND number IS NOT NULL",
};
const LAYOUTS: Readonly<Record<string, readonly string[]>> = {
  invoice: ["A4", "A5"],
  despatch: ["A4", "A5"],
  proforma: ["A4"],
  receipt: ["A5", "receipt-80"],
};
/** The old debt, or a sum it is in: an amount no sample comes near. */
const OLD = 777_777_700;
const TOLD = /7\.7[78]\d\.\d{3},\d\d/u;

const textOf = (html: string): string =>
  html
    .replace(/<style[\s\S]*?<\/style>/gu, "")
    .replace(/<[^>]+>/gu, " ")
    .replace(/\s+/gu, " ");

describe("a cari with an old debt", () => {
  it("finds it on no paper of another job", () => {
    let engine: BookkeepingWorld | undefined;
    const books = openBooks({
      sector: {
        sample: SAMPLE,
        operations: (world) => {
          engine = world;
          return {};
        },
      },
    });
    const { call } = books;
    const { db } = (engine as unknown as BookkeepingWorld).data;
    call("sample.load");
    const accounts = db
      .prepare(
        "SELECT id FROM party_account WHERE currency = 'TRY' AND deleted_at IS NULL"
      )
      .all() as { id: string }[];
    for (const { id } of accounts)
      books.entry(id, OLD, { reason: "Eski borç" });
    const print = (output: string, record: string, layout?: string): string =>
      textOf(
        call<{ html: string }>("outputs.render", {
          output,
          record,
          ...(layout === undefined ? {} : { layout }),
        }).html
      );
    const told: string[] = [];
    let printed = 0;
    for (const [output, sql] of Object.entries(PAPERS))
      for (const { id } of db.prepare(sql).all() as { id: string }[])
        for (const layout of LAYOUTS[output] ?? []) {
          const text = print(output, id, layout);
          printed += 1;
          if (TOLD.test(text)) told.push(`${output} ${id}: ${text}`);
        }
    expect(printed).toBeGreaterThan(20);
    expect(told).toEqual([]);
    // The statement is where it is told.
    expect(print("account-statement", accounts[0]?.id as string)).toMatch(TOLD);
  });

  it("is on a paper an earlier version printed with it, printed again as it was", () => {
    let engine: BookkeepingWorld | undefined;
    const books = openBooks({
      sector: {
        sample: SAMPLE,
        operations: (world) => {
          engine = world;
          return {};
        },
      },
    });
    books.call("sample.load");
    const { db } = (engine as unknown as BookkeepingWorld).data;
    const { id } = db
      .prepare(
        `SELECT id FROM commercialdocument_document
          WHERE type = 'sales_invoice' AND status = 'final'`
      )
      .get() as { id: string };
    const print = (): string =>
      textOf(
        books.call<{ html: string }>("outputs.render", {
          output: "invoice",
          record: id,
        }).html
      );
    expect(print()).not.toContain("Önceki borcunuz");
    asKeptBefore(db, "invoice", id);
    expect(print()).toContain("Önceki borcunuz 1.250,00");
    expect(print()).toContain("Toplam borcunuz 1.550,00");
  });

  it("is told of a movement three years old when no period was chosen", () => {
    const books = openBooks();
    const { call } = books;
    const ada = books.account("Ada");
    books.entry(ada, 30_000);
    books.later(3 * 365);
    type Statement = { opening: number; closing: number; rows: object[] };
    const all = call<Statement>("party.account.statement", { account: ada.id });
    expect(all).toMatchObject({ opening: 0, closing: 30_000 });
    expect(all.rows).toHaveLength(1);
    // With a period chosen it is what is carried in, and ends the same.
    expect(
      call<Statement>("party.account.statement", {
        account: ada.id,
        from: "2029-01-01",
      })
    ).toMatchObject({ opening: 30_000, closing: 30_000, rows: [] });
  });
});
