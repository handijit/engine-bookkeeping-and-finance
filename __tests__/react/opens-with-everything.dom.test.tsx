// A cari's statement opens on every movement: a period is chosen by whoever wants one.
import { useNavigation } from "@handijitcom/app-kit/react";
import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";
import type { Route } from "@handijitcom/engine-bookkeeping-and-finance/react";
import { screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { openProgram, settle } from "../support/program";

const door = vi.hoisted(() => ({
  open: (() => undefined) as (route: unknown) => void,
}));
vi.mock("../../lib/react/pages/TodayPage", () => ({
  TodayPage: () => {
    door.open = useNavigation<Route>().navigate as typeof door.open;
    return null;
  },
}));

test("what was written three years ago is there before anything is chosen", async () => {
  const { books, go } = await openProgram(
    defineBookkeepingProgram({
      id: "every",
      name: "Ön Muhasebe",
      glyph: "program-frame",
    }),
    door
  );
  books.later(-3 * 365);
  const ada = books.account("Ada Eski");
  books.entry(ada, 40_000);
  books.later(3 * 365);
  await go({ view: "account", id: ada.id, tab: "statement" });
  await settle(300);
  expect(screen.getByTestId("account-statement").textContent).toContain(
    "400,00"
  );
  expect(screen.queryByText("Bu tarihler arasında hareket yok.")).toBeNull();
}, 60_000);
