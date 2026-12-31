// A sector's items stand in the menu in the profile's order; a program without a sector has the
// engine's items alone.
import { tourTargets } from "@handijitcom/app-kit/react";
import { defineSector } from "@handijitcom/engine-kit";
import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";
import type { BookkeepingPoints } from "@handijitcom/engine-bookkeeping-and-finance";
import { expect, test } from "vitest";

import { isInProgram, itemsOf } from "../../lib/react/menu";
import { toursOf } from "../../lib/react/tours";

const PLAIN = defineBookkeepingProgram({
  id: "duz",
  name: "Düz",
  glyph: "program-frame",
});
const SHOP = defineBookkeepingProgram({
  id: "dukkan",
  name: "Dükkân",
  glyph: "program-frame",
  menu: ["today", "sale", "accounts", "documents", "reports"],
  sector: defineSector<never, BookkeepingPoints>({
    id: "dukkan",
    label: "Dükkân",
    points: { menu: [{ id: "sale", label: "Satış" }] },
  }),
});
const SCREENS = {
  menu: { sale: { icon: null, screens: ["plan"] } },
  screens: { sale: () => null, plan: () => null },
};

test("a program without a sector has the engine's menu", () => {
  expect(itemsOf(PLAIN, undefined).map(({ label }) => label)).toEqual([
    "Bugün",
    "Cariler",
    "Faturalar",
    "Kasa ve banka",
    "Vadeler",
    "Çek ve senet",
    "Ürünler",
    "Raporlar",
  ]);
  expect(isInProgram(PLAIN)("cheques")).toBe(true);
});

test("a sector's item stands where the profile puts it, current on its own pages", () => {
  const items = itemsOf(SHOP, SCREENS);
  expect(items.map(({ label }) => label)).toEqual([
    "Bugün",
    "Satış",
    "Cariler",
    "Faturalar",
    "Raporlar",
  ]);
  expect(items[1]).toMatchObject({
    route: { view: "sector:sale" },
    matches: ["sector:plan"],
  });
  expect(isInProgram(SHOP)("cheques")).toBe(false);
});

test("an item without a screen is refused as the program starts", () => {
  expect(() => itemsOf(SHOP, { menu: {}, screens: {} })).toThrow(/sale/);
});

test("the general tour stops at every item of the menu, then at Ayarlar and Yardım", () => {
  const items = [
    ...itemsOf(PLAIN, undefined).map(({ label }) => label),
    "Ayarlar",
    "Yardım",
  ];
  const steps = toursOf(PLAIN.term)[0]?.steps ?? [];
  expect(steps.map(({ target }) => String(target))).toEqual(
    items.map((label) => String(tourTargets.menu(label)))
  );
});

test("a tour's step names the tab it needs: a page is opened on the tab it was left on", () => {
  const TABBED = [
    "accounts",
    "cheques",
    "documents",
    "dues",
    "products",
    "treasury",
  ];
  const [, ...tasks] = toursOf((key) => key);
  const unnamed = tasks.flatMap(({ id: tour, steps }) =>
    steps
      .filter(
        ({ route }) =>
          route !== undefined &&
          TABBED.includes(route.view) &&
          !("tab" in route)
      )
      .map(({ id }) => `${tour}: ${id}`)
  );
  expect(tasks.length).toBeGreaterThan(5);
  expect(unnamed).toEqual([]);
});
