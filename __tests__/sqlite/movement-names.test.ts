// The "Tür" column of a statement names every kind of movement the program can write. The ledger
// takes any kind, and one without a name is shown as it is stored ("installment").
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { PARTY_TEXTS } from "@handijitcom/domain-party";
import { expect, test } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openBooks } from "../support/books";

const PACKAGES = join(import.meta.dirname, "../../node_modules/@handijitcom");

test("every kind the packages write to the ledger has a name", () => {
  const kinds = new Set(
    readdirSync(PACKAGES)
      .filter((name) => name.startsWith("domain-"))
      .flatMap((name) => {
        const build = join(PACKAGES, name, "build");
        return readdirSync(build)
          .filter((file) => file.endsWith(".cjs"))
          .flatMap((file) => [
            ...readFileSync(join(build, file), "utf8").matchAll(
              /(?:movementKind: |LATE_KIND = )"(\w+)"/g
            ),
          ])
          .map(([, kind]) => kind as string);
      })
  );
  // What is known to be written: without them the search itself is broken.
  expect([...kinds]).toEqual(
    expect.arrayContaining(["invoice", "return", "installment", "accrual"])
  );
  expect(
    [...kinds].filter((kind) => !(kind in PARTY_TEXTS.movementKinds))
  ).toEqual([]);
});

test("no line of a statement shows a kind as it is stored", () => {
  const books = openBooks({ sector: { sample: SAMPLE } });
  books.call("sample.load");
  const stored = books
    .read<{ kind: string }>("SELECT DISTINCT kind FROM party_movement")
    .map(({ kind }) => kind);
  expect(stored.length).toBeGreaterThan(5);
  expect(stored.filter((kind) => !(kind in PARTY_TEXTS.movementKinds))).toEqual(
    []
  );
  const types = books.list("party.account", { limit: 100 }).flatMap(({ id }) =>
    books
      .call<{ rows: { type: string }[] }>("party.account.statement", {
        account: id,
      })
      .rows.map(({ type }) => type)
  );
  expect(types.length).toBeGreaterThan(30);
  expect([...new Set(types.filter((type) => !/^\p{Lu}/u.test(type)))]).toEqual(
    []
  );
});
