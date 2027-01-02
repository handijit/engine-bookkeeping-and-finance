// Each figure at the foot of the program opens the list it is the total of, wherever that list was left.
import {
  BAR_FIGURES,
  defineBookkeepingProgram,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";

import { openProgram, settle, shownText } from "../support/program";

const LISTS = {
  receivable: /^Alacaklarımız|^Borçlu/u,
  payable: /^Borçlu olduklarımız/u,
  cash: /^Kasa ve bankalar/u,
  bank: /^Kasa ve bankalar/u,
  "due-today": /^Bugün/u,
  overdue: /^Vadesi geçen|^Geciken/u,
} as const;

test("every figure of the bar opens its own list", async () => {
  const { books, go } = await openProgram(
    defineBookkeepingProgram({
      id: "bar",
      name: "Ön Muhasebe",
      glyph: "program-frame",
      bar: BAR_FIGURES.map((id) => ({ id, label: `Rakam ${id}` })),
    })
  );
  books.call("treasury.account:save", {
    name: "Köşedeki kasa",
    kind: "cash",
  });
  // Left on their last tabs, the pages come back on what was pressed.
  await go({ view: "accounts", tab: "rules" });
  await go({ view: "treasury", tab: "categories" });
  await go({ view: "dues", tab: "recurring" });
  for (const id of BAR_FIGURES) {
    fireEvent.click(
      within(screen.getByRole("region", { name: "Durum çubuğu" })).getByRole(
        "button",
        {
          name: new RegExp(`^Rakam ${id}`, "u"),
        }
      )
    );
    await settle(300);
    const [chosen] = screen.getAllByRole("tab", { selected: true });
    expect(chosen?.textContent).toMatch(LISTS[id]);
    if (id === "cash") expect(shownText()).toContain("Köşedeki kasa");
    if (id === "bank") expect(shownText()).not.toContain("Köşedeki kasa");
  }
}, 60_000);
