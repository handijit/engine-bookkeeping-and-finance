import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  ALL_RECORDS,
  reportsOf,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { describe, expect, it } from "vitest";

const read = (path: string): string => readFileSync(resolve(path), "utf8");

describe("the words a user reads", () => {
  it("say a currency as people do, never by the code TRY", () => {
    const labels = Object.values(ALL_RECORDS).flatMap((record) =>
      Object.entries(record.fields).flatMap(([name, field]) =>
        name === "currency"
          ? [
              field.kind,
              ...(field.kind === "choice"
                ? field.options.map(({ label }) => label)
                : []),
            ]
          : []
      )
    );
    expect(new Set(labels)).toEqual(
      new Set(["choice", "TL", "USD", "EUR", "GBP"])
    );
    for (const { columns, filters, groupings, id } of reportsOf([30, 60, 90])) {
      const shown = [
        ...columns.map(({ key }) => key),
        ...(groupings ?? []).flatMap((grouping) => grouping.columns),
      ];
      expect({ id, isCodeShown: shown.includes("currency") }).toEqual({
        id,
        isCodeShown: false,
      });
      expect(JSON.stringify(filters)).not.toContain('"label":"TRY"');
    }
  });

  it("name the filter of what is in use the same way everywhere", () => {
    const labels = Object.values(ALL_RECORDS).flatMap(
      ({ list }) =>
        list?.filters
          ?.filter(({ id }) => id === "active")
          .map(({ label }) => label) ?? []
    );
    expect(labels.length).toBeGreaterThan(1);
    expect(new Set(labels)).toEqual(new Set(["Yalnız kullanımdakiler"]));
  });

  it("start the button of every small list with “Yeni”", () => {
    const labels = [
      ...read("lib/react/parts/lists.tsx").matchAll(/addLabel="([^"]+)"/gu),
    ].map(([, label = ""]) => label);
    expect(labels).toHaveLength(8);
    for (const label of labels) expect(label).toMatch(/^Yeni /u);
  });

  it("name no real bank in the sample", () => {
    expect(read("host/sample.ts")).not.toMatch(
      /Ziraat|Garanti|Halkbank|Akbank|İş Bankası|Yapı Kredi|Vakıf|QNB|Denizbank/iu
    );
  });
});
