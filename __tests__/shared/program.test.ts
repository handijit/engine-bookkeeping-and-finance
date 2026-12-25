import { todayIso } from "@handijitcom/app-kit";
import {
  defineBookkeepingProgram,
  isExported,
  isImported,
  MENU_ITEMS,
  MESSAGE_TEXTS,
  MODULE_LIST,
  OUTPUT_NAMES,
  RECORDS,
  quickTextOf,
  reportsOf,
  SERVICE_RECORDS,
  SETTING_DEFAULTS,
  BOOKKEEPING_CHANNELS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { BookkeepingPoints } from "@handijitcom/engine-bookkeeping-and-finance";
import { defineSector } from "@handijitcom/engine-kit";
import { describe, expect, it } from "vitest";

const SPEC = { id: "deneme", name: "Deneme", glyph: "program-frame" };

const REPORT = {
  id: "deneme.sales",
  title: "Satışlar",
  source: () => ({ sql: "SELECT 1 AS id", params: [] }),
  rowKey: "id",
  columns: [{ key: "id", label: "No", kind: "text" }],
} as const;

describe("a program on the engine", () => {
  it("has the engine's whole menu and every module unless its sector names fewer", () => {
    const program = defineBookkeepingProgram(SPEC);
    expect(program.menu).toEqual(MENU_ITEMS);
    expect(program.modules).toEqual(MODULE_LIST);
    expect(program.isModuleOn("core")).toBe(true);
    expect(program.isModuleOn("unknown")).toBe(false);
  });

  it("refuses a module set that lacks what one of its modules needs", () => {
    expect(() =>
      defineBookkeepingProgram({
        ...SPEC,
        modules: MODULE_LIST.filter((module) => module !== "core"),
      })
    ).toThrow(TypeError);
  });

  it("says the engine's words the sector's way", () => {
    const program = defineBookkeepingProgram({
      ...SPEC,
      terms: {
        account: "Müşteri",
        "account.plural": "Müşteriler",
        "account.acc": "müşteriyi",
      },
    });
    expect(program.term("account")).toBe("Müşteri");
    expect(program.lookup("account.plural")).toBe("Müşteriler");
    expect(program.lookup("unknown")).toBeUndefined();
    expect(program.text({ term: "account" })).toBe("Müşteri");
    expect(program.text("Ad")).toBe("Ad");
    expect(program.terms["account.acc"]).toBe("müşteriyi");
  });
});

describe("the names of the prices", () => {
  it("say whether VAT is in them, by the program", () => {
    const price = (pricesIncludeVat: boolean) =>
      defineBookkeepingProgram({ ...SPEC, pricesIncludeVat }).term("salePrice");
    expect(price(false)).toBe("Satış fiyatı (KDV hariç)");
    expect(price(true)).toBe("Satış fiyatı (KDV dahil)");
  });
});

describe("a ready sentence", () => {
  const texts = [
    { text: "Ekmek", shortcut: null, side: null, default_amount: null },
    {
      text: "Günlük alışveriş",
      shortcut: "İG",
      side: "debit",
      default_amount: 5_000,
    },
  ];
  it("comes by its shortcut in any case, and nothing else does", () => {
    expect(quickTextOf(texts, " ig ")?.text).toBe("Günlük alışveriş");
    expect(quickTextOf(texts, "ekmek")).toBeNull();
    expect(quickTextOf(texts, "  ")).toBeNull();
  });
});

describe("the engine's lists", () => {
  it("keeps the outputs to main and guards every write", () => {
    expect(BOOKKEEPING_CHANNELS.all).toContain("core.settings.get");
    expect(BOOKKEEPING_CHANNELS.all).not.toContain("outputs.render");
    expect(BOOKKEEPING_CHANNELS.internal).toContain("outputs.render");
    expect(BOOKKEEPING_CHANNELS.writes).toContain("core.settings.save");
    expect(BOOKKEEPING_CHANNELS.writes).not.toContain("dashboard.report.page");
  });

  it("puts every record and report in a module of the engine", () => {
    for (const { module } of [...RECORDS, ...SERVICE_RECORDS])
      expect(MODULE_LIST).toContain(module);
    for (const { group } of reportsOf([30, 60], 2_000))
      expect(MODULE_LIST).toContain(group);
  });

  it("asks for a day in no report: how things stand is of today, a period is two days", () => {
    for (const { filters = [], id } of reportsOf([30, 60], 2_000))
      expect(
        filters.filter(({ type }) => type === "date"),
        id
      ).toEqual([]);
  });

  it("gives a sector's reports the company's day, today where none is said", () => {
    const days: string[] = [];
    const program = defineBookkeepingProgram({
      ...SPEC,
      sector: defineSector<never, BookkeepingPoints>({
        id: "deneme",
        label: "Deneme",
        points: {
          reports: [
            {
              id: "deneme.sales",
              ofToday: (today) => {
                days.push(today());
                return { ...REPORT, group: "deneme" };
              },
            },
          ],
        },
      }),
    });
    program.reportsOf([30], () => "2026-12-22");
    program.reportsOf([30]);
    expect(days.at(-2)).toBe("2026-12-22");
    expect(days.at(-1)).toBe(todayIso());
  });

  it("has a default for every message text, with only the marks the text fills", () => {
    for (const { setting, marks } of MESSAGE_TEXTS) {
      const known = new Set([...marks, "müşteri", "firma", "telefon"]);
      const used = [
        ...String(SETTING_DEFAULTS[setting]).matchAll(/\{([^}]+)\}/gu),
      ].map((match) => match[1] as string);
      expect(used.filter((mark) => !known.has(mark))).toEqual([]);
    }
  });

  it("exports and imports the records that say how", () => {
    expect(isExported({ export: { columns: ["name"] } })).toBe(true);
    expect(isExported({})).toBe(false);
    expect(isImported({ import: {} })).toBe(true);
    expect(isImported({})).toBe(false);
  });

  it("names every output", () => {
    for (const name of Object.values(OUTPUT_NAMES)) expect(name).not.toBe("");
  });
});
