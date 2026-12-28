// Every letter of the sample, read as the other side reads it: named, with no box left empty.
import { expect, it } from "vitest";

import type { BookkeepingWorld } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import { SAMPLE } from "../../host/sample";
import { openBooks } from "../support/books";

it("a letter leaves out what is not known of the cari", () => {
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
  const accounts = db
    .prepare("SELECT id FROM party_account WHERE deleted_at IS NULL")
    .all() as { id: string }[];
  let empty = 0;
  for (const { id } of accounts) {
    const { fileName, html, title } = books.call<{
      html: string;
      title?: string;
      fileName?: object;
    }>("outputs.render", { output: "account-card", record: id });
    expect(title).toBeTruthy();
    expect(fileName).toMatchObject({
      of: expect.stringMatching(/./u) as string,
      document: "Cari bilgileri",
    });
    expect(html).not.toMatch(
      /hd-field__value">(?:–|\s*)<|undefined|NaN|\[object/u
    );
    if (!html.includes("VKN / TCKN")) empty += 1;
  }
  // The sample has both: one with its number and one without.
  expect(empty).toBeGreaterThan(0);
  expect(empty).toBeLessThan(accounts.length);
});
