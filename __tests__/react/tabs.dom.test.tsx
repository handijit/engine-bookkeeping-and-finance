// A screen stays as it was behind the others: what was saved, asked for or deleted there is not
// met again.
import { defineBookkeepingProgram } from "@handijitcom/engine-bookkeeping-and-finance";
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { openProgram, settle } from "../support/program";

vi.mock("../../lib/react/pages/TodayPage", () => ({ TodayPage: () => null }));

const open = () =>
  openProgram(
    defineBookkeepingProgram({
      id: "tabs",
      name: "Ön Muhasebe",
      glyph: "program-frame",
    })
  );
const press = async (name: RegExp | string): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle(300);
};
const choose = async (name: string): Promise<void> => {
  fireEvent.click(
    screen.getByRole("button", { name: /(Diğer|Liste) işlemler|^Diğer/u })
  );
  await settle();
  fireEvent.click(screen.getByRole("menuitem", { name }));
  await settle(300);
};

test("a document put right leaves no window over the cancelled one", async () => {
  const { books, go } = await open();
  const { id: accountId } = books.account("Sekme carisi");
  const draft = books.call<{ id: string }>("billing.document.write", {
    type: "sales_invoice",
    date: "2026-12-22",
    accountId,
    lines: [
      {
        description: "Keşif",
        quantity: 10_000,
        unitCode: "C62",
        unitPrice: 10_000_000,
        vatRate: 2_000,
      },
    ],
  });
  const { version } = books.get("billing.document", draft.id);
  books.call("billing.invoice.issue", { id: draft.id, version });
  await go({ view: "document", id: draft.id });
  await choose("İptal et ve düzelt");
  fireEvent.submit(
    screen.getByRole("dialog").querySelector("form") as HTMLFormElement
  );
  await settle(400);
  // The draft is on view; the cancelled one stays behind it.
  expect(
    screen.getByTestId("document").closest('[style*="none"]')
  ).not.toBeNull();
  await go({ view: "document", id: draft.id });
  expect(screen.queryByRole("dialog")).toBeNull();
}, 60_000);

test("a key opens its window as often as it is pressed", async () => {
  const { go } = await open();
  await go({ view: "accounts" });
  for (const time of ["first", "second"]) {
    fireEvent.keyDown(document.body, { key: "n", ctrlKey: true });
    await settle(300);
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
    await settle(300);
    expect(screen.queryByRole("dialog"), time).toBeNull();
  }
}, 60_000);

test("a deleted record leaves its list in its place", async () => {
  const { books, go } = await open();
  const { id } = books.account("Silinen cari");
  await go({ view: "account", id });
  await choose("Sil");
  await press("Cariyi sil");
  expect(screen.getByTestId("accounts")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Silinen cari" })).toBeNull();
}, 60_000);

test("what a message offers opens its record, whichever tab is on view", async () => {
  const { books, go } = await open();
  books.save("treasury.category", { name: "Deneme gideri" });
  await go({ view: "treasury" });
  await press("Gider yaz");
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText(/^Tutar/u), {
    target: { value: "50" },
  });
  // The computer's day is later than the file's.
  fireEvent.change(dialog.getByLabelText(/^Tarih/u), {
    target: { value: "2026-12-22" },
  });
  fireEvent.click(dialog.getByRole("combobox", { name: /türü/u }));
  await settle();
  fireEvent.click(screen.getByRole("option", { name: /Deneme gideri/u }));
  await settle();
  fireEvent.submit(
    screen.getByRole("dialog").querySelector("form") as HTMLFormElement
  );
  await settle(400);
  expect(screen.queryByRole("dialog")).toBeNull();
  await go({ view: "accounts" });
  await press("Fişini ekle");
  expect(screen.getByTestId("cash-movement")).toBeTruthy();
}, 60_000);
