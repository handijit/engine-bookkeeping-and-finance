// "Belgeye en az bir satır girin." leads to where a line is added.
import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { openProgram, settle } from "../support/program";

vi.mock("../../lib/react/pages/TodayPage", () => ({ TodayPage: () => null }));

test("a document without a line opens the list its lines are chosen from", async () => {
  const { books, go } = await openProgram(
    defineBookkeepingProgram({
      id: "no-line",
      name: "Ön Muhasebe",
      glyph: "program-frame",
    })
  );
  books.account("Ada Yapı");
  await go({ view: "document-edit", type: "sales_invoice" });
  await settle(300);
  fireEvent.click(await screen.findByRole("button", { name: /^Faturayı kes/ }));
  await settle(300);
  fireEvent.click(
    within(screen.getByRole("region", { name: "Düzeltilecekler" })).getByRole(
      "button",
      { name: /en az bir satır/ }
    )
  );
  await settle(300);
  const picker = screen.getByRole("combobox", { name: /Satır ekle/ });
  expect(picker.getAttribute("aria-expanded")).toBe("true");
});
