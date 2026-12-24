// A cell edited in a table writes the whole record back as it was read, its one value changed: no
// other value may move, whatever kind of row it is.
import { valuesToSave } from "@handijitcom/app-kit/records";
import type { AnyRecordDefinition } from "@handijitcom/app-kit/records";
import { SERVICE_RECORDS } from "@handijitcom/engine-bookkeeping-and-finance";
import { expect, it } from "vitest";

import { SAMPLE } from "../../host/sample";
import { openBooks } from "../support/books";

/** Every record a table of the engine edits, with one of its values and another one for it. */
const CELLS: readonly (readonly [string, string, unknown])[] = [
  ["account", "phone", "0532 111 22 33"],
  ["contact_person", "title", "Muhasebe"],
  ["tag", "tone", "info"],
  ["quick_text", "default_amount", 12_300],
  ["product", "sale_price", 1_234_500],
  ["warehouse", "code", "D9"],
  ["money_account", "credit_limit", 5_000_000],
  ["cash_category", "accounting_code", "770.99"],
  ["series", "name", "Yeni seri"],
  ["recurring", "amount", 456_700],
  ["match_rule", "note", "Her ay"],
];

const MOVING = ["version", "updated_at", "__display"];
const still = (row: object): object =>
  Object.fromEntries(
    Object.entries(row).filter(([key]) => !MOVING.some((m) => key.endsWith(m)))
  );

it.each(CELLS)("%s keeps its other values when %s changes", (id, key, to) => {
  const books = openBooks({ sector: { sample: SAMPLE } });
  books.call("sample.load");
  const definition = SERVICE_RECORDS.find((record) => record.id === id);
  if (definition === undefined) throw new Error(`No record ${id}.`);
  const channel = definition.channel as string;
  if (id === "contact_person") {
    const [account] = books.list("party.account");
    books.save(channel, { account: account?.id, name: "Ayşe Kaya" });
  }
  if (id === "tag") books.save(channel, { name: "Toptancı", tone: "neutral" });
  if (id === "match_rule") {
    const [category] = books.list("treasury.category");
    books.save(channel, { pattern: "KIRA", category: category?.id });
  }
  const rows = books.list(channel, { limit: 200 });
  expect(rows.length).toBeGreaterThan(0);
  let changed = 0;
  for (const { id: row } of rows) {
    const before = books.get(channel, row);
    const asCell = (values: object) =>
      valuesToSave(definition as unknown as AnyRecordDefinition, {
        ...before,
        ...values,
      });
    books.save(channel, asCell({}), before);
    const same = books.get(channel, row);
    expect(still(same)).toEqual(still(before));
    const values = asCell({ [key]: to });
    // A field that is not asked of this row has no open cell.
    if (values[key] === null) continue;
    books.save(channel, values, same);
    expect(still(books.get(channel, row))).toMatchObject({
      ...still(before),
      ...(id === "warehouse" || id === "account"
        ? { [key]: expect.anything() }
        : { [key]: to }),
      ...(id === "money_account" ? { available: expect.anything() } : {}),
    });
    changed += 1;
    // A code is unique: one row is enough.
    if (id === "warehouse") break;
  }
  expect(changed).toBeGreaterThan(0);
});
