// A record with a currency of its own says all its money in it: an amount left out would show "TL"
// beside a dollar.
import { ALL_RECORDS } from "@handijitcom/engine-bookkeeping-and-finance";
import { expect, it } from "vitest";

it("says a record's money in the record's own currency", () => {
  const silent = ALL_RECORDS.filter((record) => "currency" in record.fields)
    .flatMap((record) =>
      Object.entries(record.fields).map(([id, field]) => ({
        id: `${record.id}.${id}`,
        field,
      }))
    )
    .filter(
      ({ field }) =>
        field.kind === "number" &&
        field.scale === "kurus" &&
        field.currency === undefined
    )
    .map(({ id }) => id);
  expect(silent).toEqual([]);
});
