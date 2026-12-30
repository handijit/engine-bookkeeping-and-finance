// What is typed on a page waits in its tab: the page reads again as it comes back on view, and
// nothing read is written over what the user typed.
import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";
import type { Route } from "@handijitcom/engine-bookkeeping-and-finance/react";
import { fireEvent, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { openProgram, settle } from "../support/program";

vi.mock("../../lib/react/pages/TodayPage", () => ({ TodayPage: () => null }));

/** The field on view: the pages of the tabs behind stay in the document, undrawn. */
const field = (name: RegExp): HTMLInputElement =>
  screen
    .getAllByLabelText<HTMLInputElement>(name)
    .find(
      (each) => each.closest('[style*="none"]') === null
    ) as HTMLInputElement;

test("a page that comes back on view has what was typed on it", async () => {
  const { books, go } = await openProgram(
    defineBookkeepingProgram({
      id: "kept-typing",
      name: "Ön Muhasebe",
      glyph: "program-frame",
    })
  );
  const [draft] = books.list("billing.document", {
    filters: { state: ["draft"] },
  });
  const pages: readonly (readonly [Route, RegExp, string])[] = [
    [{ view: "document-edit", type: "sales_invoice" }, /^Not$/, "Kapıda"],
    [{ view: "document-edit", id: draft?.id as string }, /^Not$/, "Depoda"],
    [{ view: "count" }, /^Barkod okutun/, "çay"],
    [{ view: "day-end" }, /^Sayılan tutar/, "125"],
    [{ view: "period-close" }, /^Müşteri$/, "120.99"],
    [{ view: "accounts", tab: "rules" }, /^İlk sütun/, "25"],
    [{ view: "accounts", tab: "rules" }, /^Aylık gecikme faizi/, "3"],
    [{ view: "settings", section: "company" }, /^Ünvan/, "Demir Ltd."],
  ];
  for (const [route, name, typed] of pages) {
    await go(route);
    await settle(300);
    fireEvent.change(field(name), { target: { value: typed } });
    await go({ view: "treasury" });
    // Something is written meanwhile: every page reads again.
    books.account(`Bu arada ${typed}`);
    await go(route);
    await settle(300);
    expect(field(name).value, JSON.stringify(route)).toBe(typed);
  }
}, 90_000);
