// A form or a page that waits for its reads stays shut when one of them is refused: the data process answers
// each read the dialogs and the records' pages wait for, asked as they ask it, in books with the sample in them.
import { expect, test } from "vitest";

import { SAMPLE } from "../host/sample";
import { openBooks } from "./support/books";

/** What a record's page reads beside its row, with the name the record is asked by. */
const PAGES = [
  ["billing.document", "billing.document.view", "id"],
  ["cheques.cheque", "cheques.view", "id"],
  ["treasury.movement", "treasury.movement.view", "id"],
  ["treasury.account", "treasury.account.statement", "account"],
  ["catalog.product", "catalog.stock.view", "product"],
  ["party.account", "party.account.state", "account"],
  ["party.account", "party.account.notes", "account"],
  ["party.account", "party.account.statement", "account"],
  ["party.account", "party.duplicates.merged", "account"],
] as const;

type Named = { id: string; kind: string; name: string };

test("the reads the forms and the pages wait for are answered", () => {
  const books = openBooks({ sector: { sample: SAMPLE } });
  books.call("sample.load");
  // What was given up is opened too: every issued document that can be is cancelled, and the money
  // that can be is taken back.
  for (const { id } of books.list("billing.document", { limit: 200 }))
    books.refused("billing.document.cancel", { id, reason: "Vazgeçildi" });
  for (const { id } of books.list("treasury.movement", { limit: 200 }))
    books.refused("treasury.movement.takeBack", { id, reason: "Yanlış" });
  expect(
    books.list("billing.document", { filters: { state: ["cancelled"] } }).length
  ).toBeGreaterThan(3);
  const accounts = books.list("party.account", { limit: 200 });
  const reads: [string, unknown][] = [
    ["treasury.account:list", { filters: { active: true }, limit: 200 }],
    ["treasury.category:list", { filters: { kind: ["income"] }, limit: 200 }],
    ["treasury.category:list", { filters: { kind: ["expense"] }, limit: 200 }],
    [
      "party.quick-text:list",
      { filters: { scope: ["party_movement"] }, limit: 200 },
    ],
    ["party.group:list", { limit: 200 }],
    ["party.tag:list", { limit: 200 }],
    ["catalog.warehouse:list", { limit: 200 }],
    ["catalog.group:list", { limit: 200 }],
    ["catalog.count.sheet", { group: null }],
    ["accountingExport.check", { period: "2026-11" }],
    ...["TRY", "USD", "EUR", "GBP"].map((currency): [string, unknown] => [
      "billing.places",
      { currency },
    ]),
    ...books
      .list("catalog.group", { limit: 200 })
      .map(({ id }): [string, unknown] => [
        "catalog.count.sheet",
        { group: id },
      ]),
    ...books
      .list("catalog.warehouse", { limit: 200 })
      .map(({ id }): [string, unknown] => [
        "catalog.count.sheet",
        { warehouse: id, group: null },
      ]),
    ...PAGES.flatMap(([record, channel, key]) =>
      books
        .list(record, { limit: 200 })
        .map(({ id }): [string, unknown] => [channel, { [key]: id }])
    ),
    ...books
      .list("reconciliation.line", { limit: 200 })
      .map(({ id }): [string, unknown] => [
        "reconciliation.candidates",
        { line: id },
      ]),
    ...books
      .list("treasury.account", {
        filters: { kind: ["bank", "pos", "credit_card", "loan", "lease"] },
        limit: 200,
      })
      .flatMap(({ id }): [string, unknown][] => [
        ["reconciliation.state", { account: id }],
        ["reconciliation.suggest", { account: id }],
      ]),
    ...accounts.flatMap((account): [string, unknown][] => {
      const { id, name, phone, tax_number } = account as unknown as Named & {
        phone: string | null;
        tax_number: string | null;
      };
      return [
        ["party.account:get", id],
        ["schedules.lateCharge.suggest", { account: id }],
        ["schedules.discount.preview", { account: id, date: "2026-12-22" }],
        ["billing.allocate.preview", { account: id, amount: 100, way: "in" }],
        ["billing.allocate.preview", { account: id, amount: 100, way: "out" }],
        [
          "party.duplicates.find",
          {
            name,
            phone: phone ?? "",
            tax_number: tax_number ?? "",
            exclude: id,
          },
        ],
      ];
    }),
  ];
  expect(new Set(reads.map(([channel]) => channel)).size).toBe(27);
  const refused = reads.flatMap(([channel, input]) => {
    const refusal = books.refused(channel, input);
    return refusal === null ? [] : [{ channel, input, refusal }];
  });
  expect(refused).toEqual([]);
});
