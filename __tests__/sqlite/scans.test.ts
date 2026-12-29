import { watchScans } from "@handijitcom/engine-kit/testing";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { expect, it } from "vitest";

import { openBooks } from "../support/books";

// The lines of a company of some years are a hundred thousand; the lists say what each record is for.
it("reads the lines of no document but the ones it shows", () => {
  let world: BookkeepingWorld | undefined;
  const books = openBooks({
    sector: {
      operations: (opened) => {
        world = opened;
        return {};
      },
    },
  });
  const { id: accountId } = books.account("Ada");
  const watch = watchScans((world as BookkeepingWorld).data.db, [
    "commercialdocument_line",
  ]);
  const { id, version } = books.call<{ id: string; version: number }>(
    "billing.document.write",
    {
      type: "sales_invoice",
      date: "2026-12-22",
      accountId,
      lines: [
        {
          description: "Keşif",
          quantity: 10_000,
          unitCode: "C62",
          unitPrice: 1_000_000,
          vatRate: 2_000,
        },
      ],
    }
  );
  books.call("billing.invoice.issue", { id, version });
  books.call("billing.document.view", { id });
  expect(books.list("billing.document")).toMatchObject([{ contents: "Keşif" }]);
  books.list("party.account");
  books.call("party.account.statement", { account: accountId });
  books.call("dashboard.today");
  books.call("billing.document.cancel", { id });
  expect(watch.findings()).toEqual([]);
});
