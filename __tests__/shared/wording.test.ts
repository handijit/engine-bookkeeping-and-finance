import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import * as engine from "@handijitcom/engine-bookkeeping-and-finance";
import {
  ALL_RECORDS,
  defineBookkeepingProgram,
  FORM_PARTS,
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
    for (const { columns, filters, groupings, id } of reportsOf(
      [30, 60, 90],
      2_000
    )) {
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
      ...read("lib/react/parts/lists.tsx").matchAll(
        /addLabel=(?:\{say\()?"([^"]+)"/gu
      ),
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

/** The word "cari" in any of its forms, as a whole word. */
const CARI =
  /(?<!\p{L})cari(?:ler|leri|lerin|yi|ye|nin|den|de|si|sinde)?(?!\p{L})/iu;

describe("a program that calls a cari a customer", () => {
  const program = defineBookkeepingProgram({
    id: "deneme",
    name: "Deneme",
    glyph: "program-frame",
    terms: {
      account: "Müşteri",
      "due.plural": "Tahsilat",
      movement: "Hareket",
    },
  });

  it("puts its own word in a sentence with the ending it had", () => {
    expect(
      program.say("Cariyi seçin; carinin borcu Cariler > Vadeler sayfasında.")
    ).toBe(
      "Müşteriyi seçin; müşterinin borcu Müşteriler > Tahsilat sayfasında."
    );
    expect(program.say("Hangi caride, hangi carilere, carisinde?")).toBe(
      "Hangi müşteride, hangi müşterilere, müşterisinde?"
    );
    // Words that only begin so are other words.
    expect(program.say("Cariyer, carioğlu, vadeleri")).toBe(
      "Cariyer, carioğlu, vadeleri"
    );
  });

  it("names the parts of its pre-printed form in its own words", () => {
    const labels = FORM_PARTS.map(({ label }) => program.say(label));
    expect(labels).toContain("Müşteri adı ve adresi");
    expect(labels.join(" ")).not.toMatch(/cari/iu);
  });

  it("has every other term follow from it, but the ones the program says itself", () => {
    expect(program.term("account.plural")).toBe("Müşteriler");
    expect(program.term("contactGroup.acc")).toBe("müşteri grubunu");
    expect(program.term("movement")).toBe("Hareket");
    expect(program.term("due.plural")).toBe("Tahsilat");
  });

  it("reads no “cari” in its records, reports and printouts", () => {
    const labels: string[] = [];
    const walk = (value: unknown): void => {
      if (typeof value !== "object" || value === null) return;
      for (const [key, part] of Object.entries(value))
        if (typeof part !== "string") walk(part);
        else if (/^(?:label|title|description|help|placeholder)$/u.test(key))
          labels.push(part);
    };
    walk(program.records);
    walk(program.reportsOf([30, 60, 90]));
    walk(program.reportGroups);
    labels.push(
      ...Object.values(program.outputNames),
      ...Object.values(program.terms)
    );
    expect(labels.length).toBeGreaterThan(200);
    expect(labels.filter((label) => CARI.test(label))).toEqual([]);
  });

  it("reads none on its pages either: every sentence there with the word is said", () => {
    const found = globSync("lib/react/{pages,parts}/*.tsx").flatMap((path) =>
      [
        // Texts in quotes, whose nearest call before them is `say`.
        ...read(path).matchAll(/(\w*\(\s*)?(["`])((?:(?!\2)[^\\\n])*)\2/gu),
      ]
        .filter(([, call = "", , text = ""]) => {
          const written = text.replaceAll(/\$\{[^}]*\}/gu, "");
          return CARI.test(written) && !call.startsWith("say(");
        })
        .map(([, , , text]) => text)
    );
    // Labels kept in tables, said where they are drawn.
    expect(found).toEqual(["Cariye iade et", "Cariden geri al"]);
  });

  it("reads none in a list of choices: each with the word is drawn through `choice`", () => {
    const lists = Object.entries(engine).flatMap(([name, value]) =>
      Array.isArray(value) &&
      value.some(
        (option: { value?: string; label?: string }) =>
          option.value !== undefined && CARI.test(option.label ?? "")
      )
        ? [name]
        : []
    );
    expect(lists).toEqual(
      expect.arrayContaining([
        "DUE_KINDS",
        "OTHER_SOURCES",
        "QUICK_TEXT_SCOPES",
      ])
    );
    const bare = globSync("lib/react/**/*.{ts,tsx}").flatMap((path) => {
      const source = read(path).replaceAll(/import [^;]*;/gu, "");
      return lists.flatMap((name) =>
        [...source.matchAll(new RegExp(`(\\w*\\(\\s*)?\\b${name}\\b`, "gu"))]
          .filter(([, call = ""]) => !call.startsWith("choice("))
          .map(() => `${path}: ${name}`)
      );
    });
    expect(bare).toEqual([]);
    // Nor in a sentence written between tags; the help's are said whole (`articleOf`).
    const written = globSync("lib/react/{pages,parts}/*.tsx").flatMap((path) =>
      [...read(path).matchAll(/[>}]([^<>{}();="`]*)[<{]/gu)]
        .map(([, text = ""]) => text.trim())
        .filter((text) => CARI.test(text))
    );
    expect(written).toEqual([]);
  });

  it("names the kinds of its due report in its own words, the engine's without one", () => {
    const kindsIn = (reports: ReturnType<typeof reportsOf>): string => {
      const source = reports.find(({ id }) => id === "schedules.dues")?.source;
      return JSON.stringify(
        typeof source === "function" ? source({} as never) : source
      );
    };
    expect(kindsIn(program.reportsOf([30]))).toContain("'Müşteri hareketi'");
    expect(kindsIn(reportsOf([30], 2_000))).toContain("'Cari hareketi'");
  });

  it("needs a word that takes the same endings", () => {
    expect(() =>
      defineBookkeepingProgram({
        id: "deneme",
        name: "Deneme",
        glyph: "program-frame",
        terms: { account: "Danışan" },
      })
    ).toThrow(TypeError);
  });
});
