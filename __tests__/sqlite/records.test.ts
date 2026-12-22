import { newId } from "@handijitcom/data";
import {
  RECORDS,
  SERVICE_RECORDS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { describe, expect, it } from "vitest";

import { openBooks } from "../support/books";

describe("every record", () => {
  it.each([...RECORDS, ...SERVICE_RECORDS].map(({ channel }) => channel))(
    "%s says that an unknown row is not there",
    (channel) => {
      const answer = openBooks().answer(`${channel}:get`, newId());
      expect(answer).toMatchObject({ ok: false, code: "NOT_FOUND" });
    }
  );
});

describe("a card whose account went", () => {
  it("is neither reminded of nor offered as a duplicate", () => {
    let engine: BookkeepingWorld | undefined;
    const books = openBooks({
      sector: {
        operations: (world) => {
          engine = world;
          return {};
        },
      },
    });
    const { id } = books.account("Yılmaz Ticaret");
    books.save("party.promise", { account: id, promised_on: "2026-12-22" });
    const suggest = () =>
      books.call("party.duplicates.find", { name: "Yılmaz Ticaret" });
    expect(suggest()).toMatchObject([{ id }]);

    (engine as BookkeepingWorld).data.db
      .prepare("UPDATE party_account SET deleted_at = created_at")
      .run();
    expect(suggest()).toEqual([]);
    expect(books.call("party.promise.scan", {})).toEqual({
      opened: 0,
      closed: 0,
    });
  });
});

describe("the points another module holds on to", () => {
  it("writes a line inside its transaction", () => {
    openBooks({
      sector: {
        operations: (_world, { movementWithin }) => {
          expect(() =>
            movementWithin({
              account: newId(),
              date: "2026-12-22",
              side: "debit",
              amount: 100,
              description: "",
            })
          ).toThrow("Cari bulunamadı.");
          return {};
        },
      },
    });
  });
});
